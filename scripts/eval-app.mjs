// `pnpm eval:app`: measures the AI of a running OrderPilot on the synthetic POs.
// Only the lead runs it, by hand (ADR 0093).
//
// It goes through the app and never around it. It signs in as a Support user,
// uploads each document with the statement that it is synthetic, waits for the
// fields job, reads the stored fields over the API and scores them with the
// same scorer as `pnpm eval`. So the gateway, the destination policy, the daily
// call and cost ceiling (ADR 0089) and the audit all apply, exactly as for any
// upload. This script holds no key and sends none: the app's own .env decides
// which model answers.
//
// It refuses to run when CI is set, refuses any file outside the demo folder,
// the hold-out folder and the test fixtures, tells the person how many
// documents it will upload and what that may cost, and waits for "yes".
//
// Each run is kept in eval-out/app-runs with the model the app said read it, so
// a run with another AI_PROVIDER in the app's .env can be compared with it:
// `pnpm eval:compare` puts every kept run side by side.
//
//   pnpm eval:app [--api http://localhost:3000] [--holdout 4] [--keep]
//   pnpm eval:app --types [--api ...] [--keep]
//   pnpm eval:app --fields-by-type [--api ...] [--keep]
//
// With --types it uploads the documents that are not POs and scores the type
// the app stored for each, with the gate of the type figure (ADR 0097). It
// cannot be combined with --holdout.
//
// With --fields-by-type it uploads the six demo documents of customer orders
// that are a PI, an invoice or a packing list, decides the type of each as a
// Support user would (the app reads the fields only after a person decides the
// type), and scores the fields the app then stored. It cannot be combined with
// --holdout or --types: the three run on the same hourly limit of 10 uploads
// (ADR 0098).

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline/promises";

const REPO_ROOT = join(import.meta.dirname, "..");
export const OUT = join(REPO_ROOT, "eval-out");
const API_DIR = join(REPO_ROOT, "apps/api");
const TSX = join(API_DIR, "node_modules/tsx/dist/cli.mjs");

/** @typedef {{ type: string, confidence: number, reader: { mock: boolean, model: string, promptVersion: string } }} StoredType */
/** @typedef {{ status: string, reasonCode?: string | null, documentVersion?: number, classification?: (StoredType & { mustBeChosen?: boolean }) | null, fieldsReadAs?: string | null }} DocumentView */
/** @typedef {{ id: string, set: string, layout: string, pdfPath: string, expected?: string, type?: string, readable?: boolean }} ListedCase */

/** The only folders a document may come from. */
export const ALLOWED_FOLDERS = [
  join(REPO_ROOT, "apps/web/public/demo-documents"),
  join(OUT, "holdout"),
  join(REPO_ROOT, "apps/api/test/fixtures/documents"),
];

/** The app's own limit on uploads an hour (DOCUMENT_UPLOADS_PER_HOUR, 10 by default). */
export const MAX_DOCUMENTS = 10;
const WORKING = ["UPLOADED", "READING", "CLASSIFYING", "EXTRACTING"];

/**
 * @param {string} path
 * @returns {string} the real path, when it is a file directly inside an allowed folder
 */
export function assertAllowedFile(path) {
  const real = realpathSync(resolve(path));
  const inside = ALLOWED_FOLDERS.some((folder) => {
    let base;
    try {
      base = realpathSync(folder);
    } catch {
      return false;
    }
    const rel = relative(base, real);
    return (
      rel !== "" &&
      rel.toLowerCase().endsWith(".pdf") &&
      !rel.startsWith("..") &&
      !rel.includes(sep) &&
      !/^[a-z]:/i.test(rel)
    );
  });
  if (!inside) {
    throw new Error(
      `Refused: ${path} is not a PDF in the demo documents, the hold-out folder or the test fixtures.`,
    );
  }
  return real;
}

/**
 * Returns the reasons the run must not start, or an empty list.
 *
 * @param {Record<string, string | undefined>} env
 */
export function appRefusals(env) {
  const ci =
    env.CI !== undefined &&
    env.CI !== "" &&
    env.CI !== "0" &&
    env.CI !== "false";
  return ci
    ? ["CI is set. pnpm eval:app is run by a person, never in CI."]
    : [];
}

/** The app refused a type decision, with the status and the reason it gave. */
export class DecisionRefused extends Error {
  /** @param {number} status @param {string} reason */
  constructor(status, reason) {
    super(`the type decision was refused (${String(status)} ${reason})`);
    this.status = status;
    this.reason = reason;
  }
}

/** The app answered a delete with something but 200. */
export class DeleteRefused extends Error {
  /** @param {number} status */
  constructor(status) {
    super(`the app answered ${String(status)}`);
    this.status = status;
  }
}

/** A small client of the app's API, with the cookies and the CSRF header it needs. */
export class AppClient {
  /** @param {string} base @param {typeof fetch} [fetchFn] */
  constructor(base, fetchFn = fetch) {
    this.base = base.replace(/\/$/, "");
    this.fetch = fetchFn;
    /** @type {Map<string, string>} */
    this.cookies = new Map();
  }

  /** @param {Response} response */
  #keep(response) {
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(";")[0] ?? "";
      const at = pair.indexOf("=");
      if (at > 0)
        this.cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
    }
  }

  /** @param {string} method @param {string} path @param {{ headers?: Record<string, string>, body?: Buffer | string }} [init] */
  async call(method, path, init = {}) {
    /** @type {Record<string, string>} */
    const headers = {
      ...init.headers,
      cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
    };
    const csrf = this.cookies.get("op_csrf");
    if (method !== "GET" && csrf !== undefined) headers["x-csrf-token"] = csrf;
    const response = await this.fetch(`${this.base}/api/v1${path}`, {
      method,
      headers,
      body: init.body,
    });
    this.#keep(response);
    return response;
  }

  async signInAsSupport() {
    const response = await this.call("POST", "/auth/demo-login", {
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: "SUPPORT" }),
    });
    if (!response.ok) {
      throw new Error(
        `Sign-in as Support was refused (${String(response.status)}). The app needs DEMO_MODE=true.`,
      );
    }
  }

  /**
   * @param {string} path
   * @param {string} name
   * @param {{ refuseDuplicate?: boolean }} [options] a duplicate answers 200 with the id of an
   *   earlier document, so a run that scores that document would score an old upload
   * @returns {Promise<string>} the document id
   */
  async upload(path, name, { refuseDuplicate = false } = {}) {
    const real = assertAllowedFile(path);
    const response = await this.call("POST", "/documents", {
      headers: {
        "content-type": "application/pdf",
        "x-file-name": encodeURIComponent(name),
        "x-synthetic-attested": "true",
      },
      body: readFileSync(real),
    });
    if (!response.ok) {
      throw new Error(
        `The upload of ${name} was refused (${String(response.status)}).`,
      );
    }
    const body = /** @type {{ data: { id: string, duplicate?: boolean } }} */ (
      await response.json()
    );
    if (refuseDuplicate && body.data.duplicate === true) {
      throw new Error(
        `The app answered that ${name} is a duplicate of an earlier upload, so it was not read again.`,
      );
    }
    return body.data.id;
  }

  /** @param {string} id @param {{ intervalMs?: number, timeoutMs?: number }} [options] */
  async waitUntilRead(id, { intervalMs = 1000, timeoutMs = 300_000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const response = await this.call("GET", `/documents/${id}`);
      if (!response.ok)
        throw new Error(
          `Reading the document failed (${String(response.status)}).`,
        );
      const { data } = /** @type {{ data: DocumentView }} */ (
        await response.json()
      );
      if (!WORKING.includes(data.status)) return data;
      if (Date.now() > deadline)
        throw new Error("The document was still being read after 5 minutes.");
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  }

  /**
   * The stored fields, and who read them as the app says: the model is the
   * app's own setting, so a run records it rather than trusting the person.
   *
   * @param {string} id
   */
  async fields(id) {
    const response = await this.call("GET", `/documents/${id}/fields`);
    if (!response.ok)
      throw new Error(
        `The fields could not be read (${String(response.status)}).`,
      );
    const { data } =
      /** @type {{ data: { reader?: { mock: boolean, model: string, promptVersion: string }, fields: { id: string, value: string | null, confidence: number }[] } }} */ (
        await response.json()
      );
    return {
      reader:
        data.reader === undefined
          ? null
          : {
              mock: data.reader.mock,
              model: data.reader.model,
              promptVersion: data.reader.promptVersion,
            },
      fields: data.fields.map((f) => ({
        id: f.id,
        value: f.value,
        confidence: f.confidence,
      })),
    };
  }

  /**
   * A person's decision about the type, as the route takes it. 200 answers
   * `fieldsStarted`: true only when the app has begun to read the fields, in the
   * same transaction that set EXTRACTING. Anything else is a refusal with its
   * reason: 400 must_be_chosen, or 409 stale, not_in_review or not_classified.
   *
   * @param {string} id
   * @param {{ action: "confirm", documentVersion: number } | { action: "change", type: string, documentVersion: number }} body
   * @returns {Promise<{ fieldsStarted: boolean }>}
   */
  async decideType(id, body) {
    const response = await this.call("PUT", `/documents/${id}/type`, {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      /** @type {string} */
      let reason = "no reason given";
      try {
        const { error } =
          /** @type {{ error: { code: string, details?: { message: string }[] } }} */ (
            await response.json()
          );
        reason = error.details?.[0]?.message ?? error.code;
      } catch {
        // A body that is not the envelope leaves the status alone to speak.
      }
      throw new DecisionRefused(response.status, reason);
    }
    const { data } = /** @type {{ data: { fieldsStarted: boolean } }} */ (
      await response.json()
    );
    return { fieldsStarted: data.fieldsStarted === true };
  }

  /**
   * The route answers 200 for a deleted upload and 200 again for one already
   * deleted, so anything else means the upload is still there.
   *
   * @param {string} id
   */
  async remove(id) {
    const response = await this.call("DELETE", `/documents/${id}`);
    if (response.status !== 200) throw new DeleteRefused(response.status);
  }
}

/**
 * Deletes each upload unless the person asked to keep them, and lists those
 * the app would not delete.
 *
 * @param {AppClient} client
 * @param {{ caseId: string, id: string }[]} uploaded
 * @param {boolean} keep
 */
async function removeAll(client, uploaded, keep) {
  /** @type {{ caseId: string, id: string, status: number | null, error: string }[]} */
  const undeleted = [];
  if (keep) return undeleted;
  for (const { caseId, id } of uploaded) {
    try {
      await client.remove(id);
    } catch (error) {
      undeleted.push({
        caseId,
        id,
        status: error instanceof DeleteRefused ? error.status : null,
        error: error instanceof Error ? error.message : "unknown error",
      });
    }
  }
  return undeleted;
}

/**
 * Uploads each case, waits, and collects what the app stored. A case that did
 * not end in NEEDS_REVIEW has an error and no fields, and the gate fails it.
 * An upload the app would not delete is listed apart: the measurement is still
 * valid, but the person has to know the upload stayed on the site.
 *
 * @param {AppClient} client
 * @param {{ id: string, pdfPath: string }[]} cases
 * @param {{ keep?: boolean, log?: (line: string) => void, intervalMs?: number }} [options]
 */
export async function collect(
  client,
  cases,
  { keep = false, log = () => {}, intervalMs } = {},
) {
  /** @type {{ caseId: string, error: string | null, reader: object | null, fields: object[] }[]} */
  const results = [];
  /** @type {{ caseId: string, id: string }[]} */
  const uploaded = [];
  for (const c of cases) {
    log(`uploading ${c.id}`);
    try {
      const id = await client.upload(
        c.pdfPath,
        `${c.id.replace(/[^a-z0-9]+/gi, "-")}.pdf`,
      );
      uploaded.push({ caseId: c.id, id });
      const document = await client.waitUntilRead(id, { intervalMs });
      if (document.status !== "NEEDS_REVIEW") {
        results.push({
          caseId: c.id,
          error: `the document ended ${document.status}${document.reasonCode ? ` (${document.reasonCode})` : ""}`,
          reader: null,
          fields: [],
        });
      } else {
        const read = await client.fields(id);
        results.push({
          caseId: c.id,
          error: null,
          reader: read.reader,
          fields: read.fields,
        });
      }
    } catch (error) {
      results.push({
        caseId: c.id,
        error: error instanceof Error ? error.message : "unknown error",
        reader: null,
        fields: [],
      });
    }
  }
  const undeleted = await removeAll(client, uploaded, keep);
  return { results, undeleted };
}

/**
 * Uploads each case that is not a PO and collects the type the app stored for
 * it, read from the document view and never from the fields. A document with
 * no stored type, or that did not end in NEEDS_REVIEW, has an error and no type,
 * so the gate fails it: a type is never guessed.
 *
 * @param {AppClient} client
 * @param {{ id: string, pdfPath: string }[]} cases
 * @param {{ keep?: boolean, log?: (line: string) => void, intervalMs?: number }} [options]
 */
export async function collectTypes(
  client,
  cases,
  { keep = false, log = () => {}, intervalMs } = {},
) {
  /** @type {{ caseId: string, error: string | null, classification: StoredType | null }[]} */
  const results = [];
  /** @type {{ caseId: string, id: string }[]} */
  const uploaded = [];
  for (const c of cases) {
    log(`uploading ${c.id}`);
    try {
      const id = await client.upload(
        c.pdfPath,
        `${c.id.replace(/[^a-z0-9]+/gi, "-")}.pdf`,
      );
      uploaded.push({ caseId: c.id, id });
      const document = await client.waitUntilRead(id, { intervalMs });
      const classification = document.classification ?? null;
      if (document.status !== "NEEDS_REVIEW") {
        results.push({
          caseId: c.id,
          error: `the document ended ${document.status}${document.reasonCode ? ` (${document.reasonCode})` : ""}`,
          classification: null,
        });
      } else if (classification === null) {
        results.push({
          caseId: c.id,
          error: "the app stored no type for the document",
          classification: null,
        });
      } else {
        results.push({
          caseId: c.id,
          error: null,
          classification: {
            type: classification.type,
            confidence: classification.confidence,
            reader: {
              mock: classification.reader.mock,
              model: classification.reader.model,
              promptVersion: classification.reader.promptVersion,
            },
          },
        });
      }
    } catch (error) {
      results.push({
        caseId: c.id,
        error: error instanceof Error ? error.message : "unknown error",
        classification: null,
      });
    }
  }
  const undeleted = await removeAll(client, uploaded, keep);
  return { results, undeleted, kept: keep ? uploaded : [] };
}

/**
 * Uploads each of the six demo documents, decides its type as a person would,
 * and collects the fields the app stored. The app reads the fields of a PI, an
 * invoice or a packing list only after a person decides the type, so each
 * document is uploaded, left at NEEDS_REVIEW with its type stored, and then:
 * - a `confirm` when the stored type is the expected one and need not be chosen;
 * - a `change` to the expected type otherwise (a `confirm` of a type that must
 *   be chosen is refused).
 * The wait starts only after a reply with `fieldsStarted`, because the decision
 * set EXTRACTING in the same transaction, so the next poll cannot see the old
 * NEEDS_REVIEW. With `fieldsStarted` false the fields are read as they are, and
 * a 409 from the fields route (read as another type, or none) is an error
 * result, never an empty list. Each upload is listed for deletion at once, so a
 * run that stops in the middle still deletes what it uploaded.
 *
 * @param {AppClient} client
 * @param {{ id: string, type: string, pdfPath: string }[]} cases
 * @param {{ keep?: boolean, log?: (line: string) => void, intervalMs?: number }} [options]
 */
export async function collectTypedFields(
  client,
  cases,
  { keep = false, log = () => {}, intervalMs } = {},
) {
  /** @type {{ caseId: string, error: string | null, decided: "confirm" | "change" | null, storedType: string | null, reader: object | null, fields: object[] }[]} */
  const results = [];
  /** @type {{ caseId: string, id: string }[]} */
  const uploaded = [];
  for (const c of cases) {
    log(`uploading ${c.id}`);
    /** @type {"confirm" | "change" | null} */
    let decided = null;
    /** @type {string | null} */
    let storedType = null;
    try {
      const id = await client.upload(
        c.pdfPath,
        `${c.id.replace(/[^a-z0-9]+/gi, "-")}.pdf`,
        { refuseDuplicate: true },
      );
      uploaded.push({ caseId: c.id, id });
      const first = await client.waitUntilRead(id, { intervalMs });
      const refusal = endedBadly(first);
      if (refusal !== null) throw new Error(refusal);
      const stored = first.classification ?? null;
      storedType = stored?.type ?? null;
      const version = first.documentVersion;
      if (version === undefined)
        throw new Error("the app gave no document version to decide with");
      decided =
        stored !== null &&
        stored.type === c.type &&
        stored.mustBeChosen !== true
          ? "confirm"
          : "change";
      log(`deciding ${c.id}: ${decided}`);
      const reply = await client.decideType(
        id,
        decided === "confirm"
          ? { action: "confirm", documentVersion: version }
          : { action: "change", type: c.type, documentVersion: version },
      );
      let view = first;
      if (reply.fieldsStarted) {
        view = await client.waitUntilRead(id, { intervalMs });
        const failed = endedBadly(view);
        if (failed !== null) throw new Error(failed);
      }
      if (
        view.fieldsReadAs !== undefined &&
        view.fieldsReadAs !== null &&
        view.fieldsReadAs !== c.type
      ) {
        throw new Error(
          `the fields were read as ${view.fieldsReadAs}, not as ${c.type}`,
        );
      }
      const read = await client.fields(id);
      results.push({
        caseId: c.id,
        error: null,
        decided,
        storedType,
        reader: read.reader,
        fields: read.fields,
      });
    } catch (error) {
      results.push({
        caseId: c.id,
        error: error instanceof Error ? error.message : "unknown error",
        decided,
        storedType,
        reader: null,
        fields: [],
      });
    }
  }
  const undeleted = await removeAll(client, uploaded, keep);
  return { results, undeleted, kept: keep ? uploaded : [] };
}

/**
 * Why a document that stopped working is not ready, or null when it is.
 *
 * @param {DocumentView} view
 * @returns {string | null}
 */
function endedBadly(view) {
  return view.status === "NEEDS_REVIEW"
    ? null
    : `the document ended ${view.status}${view.reasonCode ? ` (${view.reasonCode})` : ""}`;
}

/**
 * The lines that say the uploads were kept on purpose, or none.
 *
 * @param {{ caseId: string, id: string }[]} kept
 * @returns {string[]}
 */
export function keptReport(kept) {
  if (kept.length === 0) return [];
  return [
    "",
    `--keep: ${String(kept.length)} upload(s) were kept on the app and not deleted:`,
    ...kept.map((k) => `- ${k.caseId}`),
    "Delete them on the Upload page. They count in the app's 10 uploads an hour and 50 a day.",
  ];
}

/**
 * The lines that say which uploads stayed on the app, or none.
 *
 * @param {{ caseId: string, status: number | null, error: string }[]} undeleted
 * @returns {string[]}
 */
export function undeletedReport(undeleted) {
  if (undeleted.length === 0) return [];
  const lines = [
    "",
    `${String(undeleted.length)} upload(s) could not be deleted and are still on the app:`,
    ...undeleted.map(
      (u) =>
        `- ${u.caseId}: ${u.status === null ? `the delete failed (${u.error})` : `the delete was refused with ${String(u.status)}`}`,
    ),
  ];
  if (undeleted.some((u) => u.status === 403)) {
    lines.push(
      "A 403 usually means the app's database lacks Support's documents.delete default permission.",
      "Run pnpm local:setup to add it, then delete these uploads on the Upload page.",
    );
  } else {
    lines.push("Delete these uploads on the Upload page.");
  }
  return lines;
}

/** @param {string[]} argv */
export function parseArgs(argv) {
  const port = process.env.API_PORT ?? "3000";
  const out = {
    api: `http://localhost:${port}`,
    holdout: 0,
    keep: false,
    types: false,
    fieldsByType: false,
  };
  let holdoutGiven = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--api") out.api = argv[++i] ?? out.api;
    else if (argv[i] === "--holdout") {
      out.holdout = Number(argv[++i] ?? "0");
      holdoutGiven = true;
    } else if (argv[i] === "--keep") out.keep = true;
    else if (argv[i] === "--types") out.types = true;
    else if (argv[i] === "--fields-by-type") out.fieldsByType = true;
    else throw new Error(`Unknown option: ${argv[i]}`);
  }
  if (!Number.isInteger(out.holdout) || out.holdout < 0)
    throw new Error("--holdout takes a whole number.");
  // The hold-out is POs and the type run uploads none, so the two cannot be asked together.
  if (out.types && holdoutGiven)
    throw new Error("--types cannot be combined with --holdout.");
  // 9 uploads of --types and 6 of this run in one process would be 15, over the 10 an hour.
  if (out.fieldsByType && out.types)
    throw new Error("--fields-by-type cannot be combined with --types.");
  // The hold-out is POs, and this run uploads the demo documents of the three other types only.
  if (out.fieldsByType && holdoutGiven)
    throw new Error("--fields-by-type cannot be combined with --holdout.");
  return out;
}

/**
 * The cases to upload: the demo POs and the Chromium PO, and `holdout`
 * documents of the hold-out folder, one layout after another, so that even
 * four documents cover the four layouts.
 *
 * @template {{ id: string, set: string, layout: string, pdfPath: string }} C
 * @param {C[]} all
 * @param {number} holdout
 * @returns {C[]}
 */
export function pickCases(all, holdout) {
  const own = all.filter((c) => c.set !== "holdout");
  /** @type {Map<string, C[]>} */
  const byLayout = new Map();
  for (const c of all.filter((c) => c.set === "holdout")) {
    byLayout.set(c.layout, [...(byLayout.get(c.layout) ?? []), c]);
  }
  /** @type {C[]} */
  const held = [];
  for (let i = 0; held.length < holdout; i++) {
    const round = [...byLayout.values()].flatMap((list) =>
      i < list.length ? [/** @type {C} */ (list[i])] : [],
    );
    if (round.length === 0) break;
    held.push(...round.slice(0, holdout - held.length));
  }
  // Fewer would make the report name a hold-out count that was never uploaded.
  if (held.length < holdout) {
    throw new Error(
      `The hold-out folder has ${String(held.length)} documents, fewer than the ${String(holdout)} asked for. pnpm eval writes the whole hold-out.`,
    );
  }
  return [...own, ...held];
}

/**
 * The documents of the type run: those of the 70 type cases that are not a PO
 * and not in the hold-out, which are the six demo documents and the three
 * fixtures. A PO is the fields' business, and the hold-out is `pnpm eval`'s.
 *
 * @template {{ set: string, expected: string }} C
 * @param {C[]} all
 * @returns {C[]}
 */
export function pickTypeCases(all) {
  return all.filter((c) => c.set !== "holdout" && c.expected !== "CUSTOMER_PO");
}

/**
 * The documents of the fields-by-type run: the six demo documents of customer
 * orders that are a PI, an invoice or a packing list. The hold-out and the
 * Chromium pages are `pnpm eval`'s, and a hold-out PI is five more per type, over
 * the hourly limit.
 *
 * @template {{ set: string }} C
 * @param {C[]} all
 * @returns {C[]}
 */
export function pickTypedCases(all) {
  return all.filter((c) => c.set === "demo");
}

/**
 * Refuses the run before any request when one of its documents is outside the
 * three allowed folders.
 *
 * @param {{ pdfPath: string }[]} cases
 */
export function assertAllAllowed(cases) {
  for (const c of cases) assertAllowedFile(c.pdfPath);
}

/**
 * The reason a run is too big for the app's hourly limit, or null. One check
 * for the default run and the type run, so neither can drift from the other.
 *
 * @param {number} count
 */
export function limitRefusal(count) {
  return count > MAX_DOCUMENTS
    ? `${String(count)} documents is over the app's limit of ${String(MAX_DOCUMENTS)} uploads an hour.`
    : null;
}

/**
 * The documents a run will upload, or an error saying why it must not start.
 *
 * @param {{ holdout: number, types: boolean, fieldsByType?: boolean }} options
 * @param {ListedCase[]} all
 */
export function chooseCases(options, all) {
  const cases = options.fieldsByType
    ? pickTypedCases(all)
    : options.types
      ? pickTypeCases(
          /** @type {(ListedCase & { expected: string })[]} */ (all),
        )
      : pickCases(all, options.holdout);
  const refusal = limitRefusal(cases.length);
  if (refusal !== null)
    throw new Error(
      options.types || options.fieldsByType
        ? refusal
        : `${refusal} Use a smaller --holdout.`,
    );
  return cases;
}

/**
 * The most paid calls a type run can make, read from the cases the CLI listed:
 * a document of a type the app reads for fields gets a type call and a fields
 * call, and any other gets the type call alone.
 *
 * @param {{ readable: boolean }[]} cases
 */
export function costLine(cases) {
  const calls = cases.reduce((n, c) => n + (c.readable ? 2 : 1), 0);
  return `Up to two calls per readable document and one per other: at most ${String(calls)} for these ${String(cases.length)}.`;
}

/** The warning of a type run. @param {{ readable: boolean }[]} cases @param {string} api */
export function typesWarning(cases, api) {
  return [
    `This will upload ${String(cases.length)} synthetic documents that are not POs to ${api}, signed in as a Support user.`,
    "The app decides which AI reads them (AI_PROVIDER in its own .env). If that is a real model,",
    "each call is paid and counted against AI_DAILY_CALL_LIMIT and AI_DAILY_COST_LIMIT_USD, and the app refuses a call past the ceiling.",
    costLine(cases),
    "Uploads are limited to 10 an hour and 50 a day, and deleted uploads still count:",
    "wait an hour after any other run.",
    "Type yes to continue: ",
  ].join("\n");
}

/**
 * The most paid calls a fields-by-type run can make, from the cases the CLI
 * listed: the type call at upload, and the fields call after the decision for a
 * type the app reads.
 *
 * @param {{ readable: boolean }[]} cases
 */
export function typedCostLine(cases) {
  const calls = cases.reduce((n, c) => n + (c.readable ? 2 : 1), 0);
  return `Two calls for each: one that reads the type, one that reads the fields once the type is decided: at most ${String(calls)} for these ${String(cases.length)}.`;
}

/** The warning of a fields-by-type run. @param {{ readable: boolean }[]} cases @param {string} api */
export function typedWarning(cases, api) {
  return [
    `This will upload ${String(cases.length)} synthetic documents that are not POs to ${api}, signed in as a Support user, and decide the type of each as that user would.`,
    "The app decides which AI reads them (AI_PROVIDER in its own .env). If that is a real model,",
    "each call is paid and counted against AI_DAILY_CALL_LIMIT and AI_DAILY_COST_LIMIT_USD, and the app refuses a call past the ceiling.",
    typedCostLine(cases),
    "Uploads are limited to 10 an hour and 50 a day, and deleted uploads still count.",
    "Each run signs in again, and the limit appears to be counted for each sign-in: two runs in a row were not refused.",
    "Type yes to continue: ",
  ].join("\n");
}

/** The warning shown before anything is sent. @param {number} count @param {string} api */
export function warning(count, api) {
  return [
    `This will upload ${String(count)} synthetic PO documents to ${api}, signed in as a Support user.`,
    "The app decides which AI reads them (AI_PROVIDER in its own .env). If that is a real model,",
    "each document is a paid call, counted against AI_DAILY_CALL_LIMIT and AI_DAILY_COST_LIMIT_USD,",
    "and the app refuses a call past the ceiling. Uploads are limited to 10 an hour and 50 a day.",
    "Type yes to continue: ",
  ].join("\n");
}

async function main() {
  const reasons = appRefusals(process.env);
  if (reasons.length > 0) {
    console.error(`pnpm eval:app refused to run:\n- ${reasons.join("\n- ")}`);
    return 1;
  }
  const options = parseArgs(process.argv.slice(2));
  mkdirSync(OUT, { recursive: true });
  const listed = spawnSync(
    process.execPath,
    [
      TSX,
      "eval/eval-cli.ts",
      options.fieldsByType
        ? "typed-cases-json"
        : options.types
          ? "type-cases-json"
          : "cases-json",
    ],
    {
      cwd: API_DIR,
      encoding: "utf8",
    },
  );
  if (listed.status !== 0) {
    console.error(listed.stderr);
    return 1;
  }
  let cases;
  try {
    cases = chooseCases(options, JSON.parse(listed.stdout));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  try {
    assertAllAllowed(cases);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }

  const terminal = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const answer = (
    await terminal.question(
      options.fieldsByType
        ? typedWarning(
            /** @type {{ readable: boolean }[]} */ (cases),
            options.api,
          )
        : options.types
          ? typesWarning(
              /** @type {{ readable: boolean }[]} */ (cases),
              options.api,
            )
          : warning(cases.length, options.api),
    )
  ).trim();
  terminal.close();
  if (answer !== "yes") {
    console.log("Nothing was sent.");
    return 1;
  }

  const client = new AppClient(options.api);
  await client.signInAsSupport();
  const { results, undeleted, kept } = options.fieldsByType
    ? await collectTypedFields(
        client,
        /** @type {{ id: string, type: string, pdfPath: string }[]} */ (
          /** @type {unknown} */ (cases)
        ),
        { keep: options.keep, log: console.log },
      )
    : options.types
      ? await collectTypes(client, cases, {
          keep: options.keep,
          log: console.log,
        })
      : {
          ...(await collect(client, cases, {
            keep: options.keep,
            log: console.log,
          })),
          kept: [],
        };
  const file = join(
    OUT,
    options.fieldsByType
      ? "app-fields-by-type.json"
      : options.types
        ? "app-types.json"
        : "app-fields.json",
  );
  writeFileSync(
    file,
    `${JSON.stringify(
      options.types || options.fieldsByType
        ? { asked: cases.map((c) => c.id), results }
        : {
            asked: cases.map((c) => c.id),
            holdoutAsked: options.holdout,
            results,
          },
      null,
      2,
    )}\n`,
  );
  const scored = spawnSync(
    process.execPath,
    [
      TSX,
      "eval/eval-cli.ts",
      options.fieldsByType
        ? "score-app-typed-fields"
        : options.types
          ? "score-app-types"
          : "score-app",
      file,
      OUT,
    ],
    {
      cwd: API_DIR,
      stdio: "inherit",
    },
  );
  // Printed after the score, and the exit code stays the gate's: the
  // measurement is valid even when the clean-up was not.
  for (const line of [...undeletedReport(undeleted), ...keptReport(kept)])
    console.error(line);
  return scored.status ?? 1;
}

if (
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === import.meta.filename
) {
  process.exitCode = await main();
}
