import { createServer } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { FakeSmtpServer } from "../../../test/support/fake-smtp-server.js";
import { AppConfig } from "../../config/app-config.js";
import { baseEnv } from "../../../test/support/base-env.js";
import type { MailSettings } from "../../config/mail-settings.js";
import { OutboundMail } from "./domain/outbound-mail.js";
import { MailUnavailableError } from "./mail-failure.js";
import {
  MailpitMailer,
  type MailpitMessage,
  type MailTransport,
} from "./mailpit-mailer.js";

// The stub advertises STARTTLS and AUTH, so a sender that used either would be
// counted. It never offers a way to deliver anywhere: nothing here leaves the
// machine.
const stub = new FakeSmtpServer({ offerSecurity: true });

const TO = "c-0001@customers.example.test";
const ID = "<draft-0a1b-v1@orderpilot.example.test>";

function settingsFor(port: number, timeoutMs = 5000): MailSettings {
  return AppConfig.fromEnv(
    baseEnv({ SMTP_PORT: String(port), SMTP_TIMEOUT_MS: String(timeoutMs) }),
  ).mail;
}

function mailOf(text = "Hello", subject = "Your order"): OutboundMail {
  const result = OutboundMail.of({ to: TO, subject, text, messageId: ID });
  if (!result.ok) throw new Error(`test message refused: ${result.refusal}`);
  return result.mail;
}

/** A port that was bound and then closed: nothing listens there. */
async function closedPort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise<void>((resolve) => {
    probe.close(() => {
      resolve();
    });
  });
  return port;
}

const lines = (text: string): string =>
  text.split("\r\n").join("\n").split("\r").join("\n");

beforeAll(async () => {
  await stub.start();
});
afterAll(async () => {
  await stub.stop();
});
afterEach(() => {
  stub.reset();
});

async function reasonOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(MailUnavailableError);
    const failure = error as MailUnavailableError;
    expect(failure.message).not.toContain("127.0.0.1");
    expect(failure.message).not.toContain(String(stub.port));
    return failure.reason;
  }
  throw new Error("expected the send to fail");
}

describe("MailpitMailer against the stub server", () => {
  it("sends one message and returns its Message-ID, with the explicit envelope", async () => {
    const mailer = new MailpitMailer(settingsFor(stub.port));
    expect(await mailer.send(mailOf())).toEqual({ messageId: ID });
    expect(stub.messages).toHaveLength(1);
    const [message] = stub.messages;
    expect(message?.envelopeFrom).toBe("orderpilot@example.test");
    expect(message?.envelopeTo).toEqual([TO]);
  });

  it("writes exactly the plain headers and nothing that adds a recipient or a list", async () => {
    await new MailpitMailer(settingsFor(stub.port)).send(mailOf());
    const names = stub.messages[0]?.headerNames ?? [];
    expect([...names].sort()).toEqual(
      [
        "Content-Transfer-Encoding",
        "Content-Type",
        "Date",
        "From",
        "Message-ID",
        "MIME-Version",
        "Subject",
        "To",
      ].sort(),
    );
    const header = (name: string): string =>
      stub.messages[0]?.headerLines.find((line) =>
        line.startsWith(`${name}:`),
      ) ?? "";
    expect(header("Content-Type").toLowerCase()).toContain("text/plain");
    expect(header("Message-ID")).toContain(ID);
    expect(header("From")).toContain("orderpilot@example.test");
    expect(header("To")).toContain(TO);
  });

  it("writes a message built around the factory with a line break in its subject as one header, never a second one", async () => {
    // A second line of defence, not the first: OutboundMail.of refuses this
    // subject, so the message here is made without it.
    const unchecked = Object.assign(
      Object.create(OutboundMail.prototype) as OutboundMail,
      {
        to: TO,
        subject: "Your order\r\nBcc: spy@example.test",
        text: "Hello",
        messageId: ID,
      },
    );
    await new MailpitMailer(settingsFor(stub.port)).send(unchecked);
    const names = stub.messages[0]?.headerNames ?? [];
    expect(names).not.toContain("Bcc");
    expect(names).toHaveLength(8);
    expect(stub.messages[0]?.envelopeTo).toEqual([TO]);
  });

  it("is never offered a way to log in or to encrypt that it takes", async () => {
    await new MailpitMailer(settingsFor(stub.port)).send(mailOf());
    expect(stub.authAttempts).toBe(0);
    expect(stub.starttlsAttempts).toBe(0);
  });

  it("round-trips a body with a dot line, a lone CR, the end-of-data marker and 4000 characters, after line ends are normalised as SMTP does", async () => {
    const bodies = [
      "one\r\n.\r\ntwo",
      "a lone CR\rhere and\nthere",
      ".starts with a dot\r\n..two dots\r\n...three",
      `${"0123456789".repeat(399)}end of 4000 chars!`.slice(0, 4000),
      "plain ASCII",
    ];
    for (const body of bodies) {
      stub.reset();
      await new MailpitMailer(settingsFor(stub.port)).send(mailOf(body));
      // SMTP carries CRLF line ends: a bare LF or CR leaves as CRLF.
      expect(
        lines(stub.messages[0]?.text ?? "").trimEnd(),
        body.slice(0, 20),
      ).toBe(lines(body).trimEnd());
    }
  });

  it("reports connect when nothing listens", async () => {
    const mailer = new MailpitMailer(settingsFor(await closedPort()));
    expect(await reasonOf(mailer.send(mailOf()))).toBe("connect");
  });

  it("reports timeout within the deadline plus a second when the server never greets", async () => {
    stub.setMode("hang");
    const mailer = new MailpitMailer(settingsFor(stub.port, 500));
    const started = Date.now();
    expect(await reasonOf(mailer.send(mailOf()))).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it("reports timeout when the server answers more slowly than the deadline", async () => {
    stub.setMode("slow", 2000);
    const mailer = new MailpitMailer(settingsFor(stub.port, 500));
    expect(await reasonOf(mailer.send(mailOf()))).toBe("timeout");
  });

  it("leaves no stray socket and no unhandled rejection after a timeout", async () => {
    const stray: unknown[] = [];
    const listener = (reason: unknown): void => {
      stray.push(reason);
    };
    process.on("unhandledRejection", listener);
    try {
      stub.setMode("hang");
      const mailer = new MailpitMailer(settingsFor(stub.port, 500));
      await reasonOf(mailer.send(mailOf()));
      // The abandoned attempt ends by itself: give it a moment, then count.
      const until = Date.now() + 2000;
      while (stub.openSockets > 0 && Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(stub.openSockets).toBe(0);
      expect(stray).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it("reports rejected for a 550 on the recipient and a 554 after the text", async () => {
    stub.setMode("refuse-rcpt");
    expect(
      await reasonOf(new MailpitMailer(settingsFor(stub.port)).send(mailOf())),
    ).toBe("rejected");
    stub.reset();
    stub.setMode("reject-data");
    expect(
      await reasonOf(new MailpitMailer(settingsFor(stub.port)).send(mailOf())),
    ).toBe("rejected");
  });

  it("reports connect for a socket dropped after EHLO", async () => {
    stub.setMode("drop");
    expect(
      await reasonOf(new MailpitMailer(settingsFor(stub.port)).send(mailOf())),
    ).toBe("connect");
  });
});

describe("MailpitMailer with a transport that answers as it likes", () => {
  const settings = settingsFor(1025);
  const fakeOf = (
    answer: () => ReturnType<MailTransport["sendMail"]>,
    seen: MailpitMessage[] = [],
    closed: { count: number } = { count: 0 },
  ): (() => MailTransport) => {
    return () => ({
      sendMail: (message) => {
        seen.push(message);
        return answer();
      },
      close: () => {
        closed.count += 1;
      },
    });
  };

  it("refuses an accepted list that is not exactly the one recipient", async () => {
    for (const accepted of [
      [],
      [TO, "other@example.test"],
      ["other@example.test"],
    ]) {
      const mailer = new MailpitMailer(
        settings,
        fakeOf(() =>
          Promise.resolve({ accepted, rejected: [], messageId: ID }),
        ),
      );
      expect(
        await reasonOf(mailer.send(mailOf())),
        JSON.stringify(accepted),
      ).toBe("rejected");
    }
  });

  it("refuses an answer that rejected anyone", async () => {
    const mailer = new MailpitMailer(
      settings,
      fakeOf(() =>
        Promise.resolve({
          accepted: [TO],
          rejected: ["x@example.test"],
          messageId: ID,
        }),
      ),
    );
    expect(await reasonOf(mailer.send(mailOf()))).toBe("rejected");
  });

  it("reads an error of an unknown shape as connect", async () => {
    for (const thrown of ["boom", 42, { weird: true }, null]) {
      const mailer = new MailpitMailer(
        settings,
        // The library may throw anything: that is what this test is about.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        fakeOf(() => Promise.reject(thrown)),
      );
      expect(
        await reasonOf(mailer.send(mailOf())),
        JSON.stringify(thrown),
      ).toBe("connect");
    }
  });

  it("hands the library the explicit message and nothing else, and closes the transport it made", async () => {
    const seen: MailpitMessage[] = [];
    const closed = { count: 0 };
    const mailer = new MailpitMailer(
      settings,
      fakeOf(
        () => Promise.resolve({ accepted: [TO], rejected: [], messageId: ID }),
        seen,
        closed,
      ),
    );
    await mailer.send(mailOf());
    expect(seen).toEqual([
      {
        envelope: { from: "orderpilot@example.test", to: [TO] },
        from: { name: "OrderPilot", address: "orderpilot@example.test" },
        to: TO,
        subject: "Your order",
        text: "Hello",
        messageId: ID,
      },
    ]);
    expect(closed.count).toBe(1);
  });

  it("closes the transport and swallows a late rejection after the deadline", async () => {
    const closed = { count: 0 };
    const quick = settingsFor(1025, 500);
    let reject: (reason: unknown) => void = () => undefined;
    const mailer = new MailpitMailer(
      quick,
      fakeOf(
        () =>
          new Promise((_resolve, rej) => {
            reject = rej;
          }),
        [],
        closed,
      ),
    );
    expect(await reasonOf(mailer.send(mailOf()))).toBe("timeout");
    expect(closed.count).toBe(1);
    reject(new Error("late"));
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  it("never puts the host or the port in what it throws", async () => {
    const mailer = new MailpitMailer(
      settings,
      fakeOf(() =>
        Promise.reject(
          Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:1025"), {
            code: "ECONNREFUSED",
          }),
        ),
      ),
    );
    try {
      await mailer.send(mailOf());
      throw new Error("expected a failure");
    } catch (error) {
      const text = `${(error as Error).message} ${JSON.stringify(error)}`;
      expect(text).not.toContain("127.0.0.1");
      expect(text).not.toContain("1025");
    }
  });
});
