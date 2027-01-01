import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Draft, DraftSend } from "@orderpilot/shared";
import {
  NotFoundError,
  UpstreamUnavailableError,
  ValidationFailedError,
} from "../../common/domain-error.js";
import { AppConfig } from "../../config/app-config.js";
import { Database } from "../../database/database.js";
import { OutboundMail } from "../mail/domain/outbound-mail.js";
import { parseReservedAddress } from "../mail/domain/reserved-address.js";
import {
  MailDisabledError,
  MailUnavailableError,
} from "../mail/mail-failure.js";
import { Mailer } from "../mail/mailer.js";
import { DraftAccess } from "./draft-access.js";
import { DraftAuditor } from "./draft-auditor.js";
import type { DraftCaller } from "./draft-caller.js";
import { raceLost } from "./draft-race-lost.js";
import { SendRefused } from "./draft-send-refused.js";
import { DraftRepository, type StoredDraft } from "./draft.repository.js";
import { draftOf } from "./draft.mapper.js";
import { DraftViews } from "./draft-views.js";
import { hasNoteToWriter } from "./domain/by-hand.js";
import { DraftContentGuard } from "./domain/draft-content-guard.js";
import { draftDigest } from "./domain/draft-digest.js";
import {
  DraftContentRefusedError,
  MailDisabledRefusedError,
  NoteToWriterError,
} from "./domain/draft-errors.js";
import { DraftLifecycle } from "./domain/draft-lifecycle.js";
import { ownWordsOf } from "./domain/own-words.js";
import { recipientRefusedError } from "./domain/recipient-words.js";

/** The time a send may take beyond its one SMTP deadline: the lock, the update and the audit row. */
const TRANSACTION_MARGIN_MS = 5000;

/**
 * Sends a draft to Mailpit, once, as a person who holds `drafts.send` (ADR
 * 0104). The only injectable that holds the `Mailer`.
 *
 * One transaction holds the draft's row lock across the SMTP call: it locks
 * the row, reads it again, checks every rule against the locked row and never
 * the request, sends, marks the row SENT with a compare and set, and writes
 * the audit row last (the audit writer takes a global chain lock until commit,
 * so writing it earlier would hold every audit write in the system for the
 * length of the call). Two senders of one draft cannot both reach SMTP, and an
 * edit or a discard that arrives meanwhile waits at the row, then finds the
 * draft changed and answers 409. Any failure rolls the transaction back; the
 * refusal or failure rows are written after that, in transactions of their own.
 */
@Injectable()
export class DraftSendService {
  private readonly logger = new Logger(DraftSendService.name);
  private readonly lifecycle = new DraftLifecycle();
  private readonly guard = new DraftContentGuard();

  constructor(
    @Inject(DraftRepository) private readonly drafts: DraftRepository,
    @Inject(DraftAuditor) private readonly auditor: DraftAuditor,
    @Inject(DraftAccess) private readonly access: DraftAccess,
    @Inject(DraftViews) private readonly views: DraftViews,
    @Inject(Mailer) private readonly mailer: Mailer,
    @Inject(Database) private readonly database: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}

  /** Whether a send can work here at all, for the list. Only this class holds the port. */
  get sendingEnabled(): boolean {
    return this.mailer.sendingEnabled;
  }

  async send(
    caller: DraftCaller,
    id: string,
    input: DraftSend,
  ): Promise<Draft> {
    await this.access.assertMayReadPrices(caller);
    const { row: current, order } = await this.access.own(caller, id);
    this.lifecycle.next(current.status, "send");
    this.lifecycle.assertSeen(current.version, input.version);
    // Set once the mail server has taken the message, so a failure after it is
    // told apart in the log: the draft is then still a draft and the inbox
    // holds one copy (ADR 0104).
    const progress = { accepted: false };
    // Read before the transaction, so that nothing is left that can fail once
    // the message has gone. A send changes no other person on the row.
    const names = await this.views.namesFor([current], [caller.userId]);
    const own = order ? ownWordsOf(order) : [];
    try {
      const sent = await this.database.transaction(
        () => this.sendLocked(caller, id, input.version, own, progress),
        { timeoutMs: this.config.mail.timeoutMs + TRANSACTION_MARGIN_MS },
      );
      return draftOf(sent, names, order);
    } catch (error) {
      throw await this.afterFailure(caller, current, error, progress.accepted);
    }
  }

  /** Runs inside the transaction. A rule that fails throws, and the transaction rolls back. */
  private async sendLocked(
    caller: DraftCaller,
    id: string,
    seenVersion: number,
    own: readonly string[],
    progress: { accepted: boolean },
  ): Promise<StoredDraft> {
    const row = await this.drafts.lockForSend(id);
    if (row === null) throw new NotFoundError("Draft");
    // The row may have moved while this request waited for the lock.
    this.lifecycle.next(row.status, "send");
    this.lifecycle.assertSeen(row.version, seenVersion);

    const to = parseReservedAddress(row.recipient);
    if (!to.ok) {
      throw new SendRefused(
        "recipient",
        { refusal: to.refusal },
        recipientRefusedError(to.refusal),
        row,
      );
    }
    // A person's text now, whoever started it: an AI text was checked when it
    // was made, and a person who edited it took it over.
    const reason = this.guard.check(
      `${row.subject}\n${row.body}`,
      "PERSON",
      own,
    );
    if (reason !== null) {
      throw new SendRefused(
        "content",
        { reason },
        new DraftContentRefusedError(reason),
        row,
      );
    }
    if (hasNoteToWriter(row.body)) {
      throw new SendRefused("note-to-writer", {}, new NoteToWriterError(), row);
    }
    const built = OutboundMail.of({
      to: to.address,
      subject: row.subject,
      text: row.body,
      messageId: OutboundMail.messageIdFor(
        row.id,
        row.version,
        this.config.mail.from.domain,
      ),
    });
    if (!built.ok) {
      throw new SendRefused(
        "content",
        { part: built.refusal },
        new ValidationFailedError([
          {
            path: built.refusal,
            message:
              "This draft cannot be sent as it is. Edit it and try again.",
          },
        ]),
        row,
      );
    }

    const { messageId } = await this.mailer.send(built.mail);
    progress.accepted = true;

    const now = new Date();
    // Compared with the version the person saw, not the one just read: a
    // second line behind the check above, so a row that moved still cannot
    // be marked sent.
    const sent = await this.drafts.markSent(id, seenVersion, {
      personId: caller.userId,
      at: now,
      to: to.address,
      subject: row.subject,
      body: row.body,
      digest: draftDigest(to.address, row.subject, row.body),
      messageId,
    });
    // The lock makes this impossible unless the row was changed behind our back.
    if (sent === null) return raceLost(this.logger, id);
    await this.auditor.record(caller, "draft.sent", sent, {
      summary: "A draft message was sent to the test inbox by a person.",
      changes: {
        ...this.auditor.shapeOf(sent),
        messageId,
        sentAt: now.toISOString(),
        fromVersion: row.version,
      },
    });
    return sent;
  }

  /**
   * After the rollback: the audit row of a refusal or of a failed send, in a
   * transaction of its own, and the error the person is shown. Whatever else
   * went wrong passes through, and a 500 carries the trace id.
   */
  private async afterFailure(
    caller: DraftCaller,
    current: StoredDraft,
    error: unknown,
    accepted: boolean,
  ): Promise<Error> {
    if (error instanceof SendRefused) {
      await this.auditor.refuse(caller, error.rule, error.row, error.extra);
      return error.error;
    }
    if (error instanceof MailUnavailableError) {
      await this.auditor.failed(caller, current, error.reason);
      return new UpstreamUnavailableError(
        "The test inbox did not take the message, so nothing was sent. Your draft is kept: try again.",
      );
    }
    if (error instanceof MailDisabledError) {
      await this.auditor.failed(caller, current, "disabled");
      return new MailDisabledRefusedError();
    }
    if (accepted) {
      this.logger.error(
        {
          draftId: current.id,
          traceId: caller.requestId,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "The test inbox took a draft message but the draft could not be marked sent",
      );
    }
    return error instanceof Error
      ? error
      : new Error("A draft could not be sent.");
  }
}
