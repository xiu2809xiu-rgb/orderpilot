import { createServer, type Server, type Socket } from "node:net";

/**
 * What the stub does with the next message, or with every message until it is
 * changed. `slow` delays the answer to the end of DATA, `hang` takes the
 * connection and never greets, `refuse-rcpt` answers 550 to the recipient,
 * `reject-data` answers 554 after the text, and `drop` closes the socket right
 * after EHLO.
 */
export type SmtpMode =
  "accept" | "slow" | "hang" | "refuse-rcpt" | "reject-data" | "drop";

export interface ReceivedMessage {
  readonly envelopeFrom: string;
  readonly envelopeTo: readonly string[];
  /** The text after dot-unstuffing, as the bytes came (a binary string). */
  readonly raw: string;
  /** The header lines, unfolded. */
  readonly headerLines: readonly string[];
  /** The header names in the order they came. */
  readonly headerNames: readonly string[];
  /** The body decoded from its Content-Transfer-Encoding as UTF-8. */
  readonly text: string;
}

interface Pending {
  from: string;
  to: string[];
  data: string;
}

const CRLF = "\r\n";

function quotedPrintableDecode(input: string): Buffer {
  const bytes: number[] = [];
  const text = input.split("=\r\n").join("").split("=\n").join("");
  for (let i = 0; i < text.length; i += 1) {
    const char = text.charAt(i);
    const hex = text.slice(i + 1, i + 3);
    if (
      char === "=" &&
      hex.length === 2 &&
      Number.isFinite(parseInt(hex, 16))
    ) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      bytes.push(text.charCodeAt(i) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

function parseMessage(
  from: string,
  to: string[],
  raw: string,
): ReceivedMessage {
  const split = raw.indexOf(CRLF + CRLF);
  const head = split < 0 ? raw : raw.slice(0, split);
  const body = split < 0 ? "" : raw.slice(split + 4);
  const headerLines: string[] = [];
  for (const line of head.split(CRLF)) {
    const last = headerLines.length - 1;
    if ((line.startsWith(" ") || line.startsWith("\t")) && last >= 0) {
      headerLines[last] = `${headerLines[last] ?? ""} ${line.trim()}`;
    } else {
      headerLines.push(line);
    }
  }
  const headerNames = headerLines.map((line) => line.split(":")[0] ?? "");
  const encoding =
    headerLines
      .find((line) =>
        line.toLowerCase().startsWith("content-transfer-encoding:"),
      )
      ?.split(":")[1]
      ?.trim()
      .toLowerCase() ?? "7bit";
  let bytes: Buffer;
  if (encoding === "quoted-printable") bytes = quotedPrintableDecode(body);
  else if (encoding === "base64") bytes = Buffer.from(body, "base64");
  else bytes = Buffer.from(body, "latin1");
  return {
    envelopeFrom: from,
    envelopeTo: to,
    raw,
    headerLines,
    headerNames,
    text: bytes.toString("utf8"),
  };
}

function addressOf(argument: string): string {
  const open = argument.indexOf("<");
  const close = argument.indexOf(">");
  return open >= 0 && close > open ? argument.slice(open + 1, close) : "";
}

/**
 * A small SMTP server on the loopback address for the tests of the sender.
 * It speaks EHLO, MAIL FROM, RCPT TO, DATA (with dot-unstuffing) and QUIT, and
 * records what it was given. With `offerSecurity` it advertises STARTTLS and
 * AUTH, and answers a client that tries either with a refusal and a count, so
 * that a sender that wrongly used them is seen. Never a real mail server:
 * nothing it receives goes anywhere.
 */
export class FakeSmtpServer {
  readonly messages: ReceivedMessage[] = [];
  connections = 0;
  dataCommands = 0;
  authAttempts = 0;
  starttlsAttempts = 0;

  private readonly sockets = new Set<Socket>();
  private readonly server: Server;
  private mode: SmtpMode = "accept";
  private delayMs = 0;
  private nextOnce: { mode: SmtpMode; delayMs: number } | null = null;
  private listening = false;

  constructor(private readonly options: { offerSecurity?: boolean } = {}) {
    this.server = createServer((socket) => {
      this.onConnection(socket);
    });
  }

  get port(): number {
    const address = this.server.address();
    if (address === null || typeof address === "string") {
      throw new Error("The stub SMTP server is not listening.");
    }
    return address.port;
  }

  /** How many connections are open right now. */
  get openSockets(): number {
    return this.sockets.size;
  }

  /** Listens on a random port, or on `port` again after a stop, so a test can bring the server back where the app expects it. */
  start(port = 0): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(port, "127.0.0.1", () => {
        this.listening = true;
        resolve();
      });
    });
  }

  /** Destroys every open socket, so a hung connection cannot keep a worker alive. */
  stop(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    if (!this.listening) return Promise.resolve();
    this.listening = false;
    return new Promise((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  /** Every message from now on, until changed. */
  setMode(mode: SmtpMode, delayMs = 0): void {
    this.mode = mode;
    this.delayMs = delayMs;
  }

  /** The next connection only. */
  once(mode: SmtpMode, delayMs = 0): void {
    this.nextOnce = { mode, delayMs };
  }

  reset(): void {
    this.messages.length = 0;
    this.connections = 0;
    this.dataCommands = 0;
    this.authAttempts = 0;
    this.starttlsAttempts = 0;
    this.mode = "accept";
    this.delayMs = 0;
    this.nextOnce = null;
  }

  private onConnection(socket: Socket): void {
    this.connections += 1;
    this.sockets.add(socket);
    socket.on("close", () => {
      this.sockets.delete(socket);
    });
    socket.on("error", () => {
      // A client that gave up resets the connection: nothing to report.
    });
    const planned = this.nextOnce ?? { mode: this.mode, delayMs: this.delayMs };
    this.nextOnce = null;
    if (planned.mode === "hang") return;
    socket.write(`220 localhost stub${CRLF}`);
    this.talk(socket, planned.mode, planned.delayMs);
  }

  private talk(socket: Socket, mode: SmtpMode, delayMs: number): void {
    let buffer = "";
    let inData = false;
    let pending: Pending = { from: "", to: [], data: "" };
    const reply = (line: string): void => {
      if (!socket.destroyed) socket.write(line + CRLF);
    };
    const finishData = (): void => {
      const unstuffed = pending.data
        .split(`${CRLF}..`)
        .join(`${CRLF}.`)
        .replace(/^\.\./, ".");
      this.messages.push(parseMessage(pending.from, pending.to, unstuffed));
      pending = { from: "", to: [], data: "" };
      if (mode === "reject-data") {
        reply("554 5.6.0 message refused");
      } else if (mode === "slow") {
        setTimeout(() => {
          reply("250 2.0.0 queued");
        }, delayMs);
      } else {
        reply("250 2.0.0 queued");
      }
    };
    socket.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("latin1");
      for (;;) {
        if (inData) {
          const end = buffer.indexOf(`${CRLF}.${CRLF}`);
          if (end < 0) {
            return;
          }
          // The dot-line's own CRLF belongs to the text: the terminator is
          // CRLF "." CRLF, and the text keeps its last line break.
          pending.data = buffer.slice(0, end + 2);
          buffer = buffer.slice(end + 5);
          inData = false;
          finishData();
          continue;
        }
        const eol = buffer.indexOf(CRLF);
        if (eol < 0) return;
        const line = buffer.slice(0, eol);
        buffer = buffer.slice(eol + 2);
        const verb = line.split(" ")[0]?.toUpperCase() ?? "";
        if (verb === "EHLO" || verb === "HELO") {
          reply(
            this.options.offerSecurity === true
              ? "250-localhost\r\n250-STARTTLS\r\n250 AUTH PLAIN LOGIN"
              : "250 localhost",
          );
          if (mode === "drop") socket.destroy();
        } else if (verb === "STARTTLS") {
          this.starttlsAttempts += 1;
          reply("454 4.7.0 TLS not available");
        } else if (verb === "AUTH") {
          this.authAttempts += 1;
          reply("535 5.7.8 not accepted");
        } else if (verb === "MAIL") {
          pending = { from: addressOf(line), to: [], data: "" };
          reply("250 2.1.0 ok");
        } else if (verb === "RCPT") {
          if (mode === "refuse-rcpt") {
            reply("550 5.1.1 no such mailbox");
          } else {
            pending.to.push(addressOf(line));
            reply("250 2.1.5 ok");
          }
        } else if (verb === "DATA") {
          this.dataCommands += 1;
          inData = true;
          reply("354 go ahead");
        } else if (verb === "QUIT") {
          reply("221 bye");
          socket.end();
        } else {
          reply("250 ok");
        }
      }
    });
  }
}
