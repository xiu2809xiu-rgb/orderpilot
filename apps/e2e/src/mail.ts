import { request } from "@playwright/test";

// The Mailpit test inbox, which is the only place a message of this stack can
// arrive. Reached on this machine's loopback, as compose publishes it.
const MAILPIT_URL = (
  process.env.MAILPIT_URL ??
  `http://127.0.0.1:${process.env.MAILPIT_UI_PORT ?? "8025"}`
).replace(/\/+$/, "");

export interface Mail {
  readonly id: string;
  readonly to: readonly string[];
  readonly subject: string;
  /** The plain text, with the line ends of mail made plain ones. */
  readonly text: string;
}

interface Summary {
  readonly ID: string;
  readonly Subject: string;
  readonly To: readonly { readonly Address: string }[];
}

/** The text as it was typed: mail carries CRLF and ends with a line end. */
export const plainText = (text: string): string =>
  text.replace(/\r\n/g, "\n").trimEnd();

/** Every message in the inbox with exactly this subject. */
export async function mailWithSubject(subject: string): Promise<Mail[]> {
  const api = await request.newContext({ baseURL: MAILPIT_URL });
  try {
    const found = await api.get("/api/v1/search", {
      params: { query: `subject:"${subject}"` },
    });
    const { messages } = (await found.json()) as { messages: Summary[] };
    return await Promise.all(
      messages
        .filter((message) => message.Subject === subject)
        .map(async ({ ID, To, Subject }) => {
          const one = await api.get(`/api/v1/message/${ID}`);
          const { Text } = (await one.json()) as { Text: string };
          return {
            id: ID,
            to: To.map((address) => address.Address),
            subject: Subject,
            text: plainText(Text),
          };
        }),
    );
  } finally {
    await api.dispose();
  }
}

/** Takes these messages out of the inbox, and no other. */
export async function deleteMail(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const api = await request.newContext({ baseURL: MAILPIT_URL });
  try {
    await api.delete("/api/v1/messages", { data: { IDs: ids } });
  } finally {
    await api.dispose();
  }
}
