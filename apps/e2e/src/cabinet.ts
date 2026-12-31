import { expect, type Page } from "@playwright/test";
import {
  COOKIES,
  DOCUMENT_HEADERS,
  documentPath,
  documentTypePath,
  documentViewResponseSchema,
  HEADERS,
  orderAttachmentsPath,
  type ClassifiedDocumentType,
} from "@orderpilot/shared";
import { apiUrl, ORIGIN } from "./env.js";
import type { FileToSend } from "./stored-documents.js";

// Documents of the person who is signed in on a page, sent and read through the
// API: for a test that is about finding them again. One sign-in may send ten
// files an hour, so such a test signs in afresh.

const READ_WITHIN_MS = 45_000;

/** What the web app sends with a write, for the sign-in of this page. */
async function writeHeaders(page: Page): Promise<Record<string, string>> {
  const cookies = await page.context().cookies();
  const csrf = cookies.find(({ name }) => name === COOKIES.csrf)?.value;
  if (!csrf) throw new Error("Nobody is signed in on this page.");
  return { Origin: ORIGIN, [HEADERS.csrf]: csrf };
}

/** Waits until a document has been read, and says which version it then has. */
async function onceRead(page: Page, id: string): Promise<number> {
  let version = 0;
  await expect
    .poll(
      async () => {
        const answer = await page.request.get(apiUrl(documentPath(id)));
        const { data } = documentViewResponseSchema.parse(await answer.json());
        version = data.documentVersion;
        return data.status;
      },
      { timeout: READ_WITHIN_MS, message: "the document is read" },
    )
    .toBe("NEEDS_REVIEW");
  return version;
}

/** Sends a file as synthetic demo data, and returns the id of its document. It has not been read yet. */
export async function sendDocument(
  page: Page,
  { name, mimeType, buffer }: FileToSend,
): Promise<string> {
  const sent = await page.request.post(apiUrl("/documents"), {
    data: buffer,
    headers: {
      ...(await writeHeaders(page)),
      "Content-Type": mimeType,
      [DOCUMENT_HEADERS.fileName]: encodeURIComponent(name),
      [DOCUMENT_HEADERS.syntheticAttested]: "true",
    },
  });
  expect(sent.status(), await sent.text()).toBe(202);
  return ((await sent.json()) as { data: { id: string } }).data.id;
}

/**
 * Sends a file, and returns the id of its document once it has been read. With a
 * type the person decides that it is this one, and what the paper says is read
 * too: without, that happens for a customer's PO alone.
 */
export async function putInCabinet(
  page: Page,
  file: FileToSend,
  type?: ClassifiedDocumentType,
): Promise<string> {
  const id = await sendDocument(page, file);
  await onceRead(page, id);
  if (type !== undefined) await decideType(page, id, type);
  return id;
}

/** Says what kind of paper a document is, as a person does on its review page, and waits until it has been read as one. */
export async function decideType(
  page: Page,
  id: string,
  type: ClassifiedDocumentType,
): Promise<void> {
  const documentVersion = await onceRead(page, id);
  const decided = await page.request.put(apiUrl(documentTypePath(id)), {
    data: { action: "change", type, documentVersion },
    headers: await writeHeaders(page),
  });
  expect(decided.status(), await decided.text()).toBe(200);
  await onceRead(page, id);
}

/** Deletes a document of the person who is signed in, as its review page does. */
export async function deleteUpload(page: Page, id: string): Promise<void> {
  const deleted = await page.request.delete(apiUrl(documentPath(id)), {
    headers: await writeHeaders(page),
  });
  expect(deleted.status(), await deleted.text()).toBe(200);
}

/** Attaches a document to an order, as its page does. */
export async function attachToOrder(
  page: Page,
  orderNo: string,
  documentId: string,
): Promise<void> {
  const attached = await page.request.post(
    apiUrl(orderAttachmentsPath(orderNo)),
    { data: { documentId }, headers: await writeHeaders(page) },
  );
  expect(attached.status(), await attached.text()).toBe(201);
}
