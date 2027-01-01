import type { Draft } from "@orderpilot/shared";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CardActions } from "./CardActions";
import { CardAlert } from "./CardAlert";
import { CardDialogs, type Asked } from "./CardDialogs";
import { CardHeading } from "./CardHeading";
import { DraftBody } from "./DraftBody";
import { DraftEditor } from "./DraftEditor";
import { OldQuantities } from "./OldQuantities";
import { needsRead } from "./problems";
import { useCardProblem } from "./useCardProblem";
import { useDraftActions } from "./useDraftActions";
import type { DraftRights } from "./useDraftRights";

/**
 * One message: read first, then the person edits, sends or discards it. What
 * went wrong stays in the card it belongs to, and the message stays with it.
 */
export function DraftCard({
  draft,
  rights,
  sendingEnabled,
  editing,
  onEditing,
  onDirty,
  takeFocus,
  onFocused,
  finishTask,
}: {
  draft: Draft;
  rights: DraftRights;
  sendingEnabled: boolean;
  editing: boolean;
  onEditing: (id: string, editing: boolean) => void;
  onDirty: (id: string, dirty: boolean) => void;
  /** A message just made: its heading takes focus. */
  takeFocus: boolean;
  onFocused: () => void;
  /** Finishes the open task that sending this message does, if there is one. */
  finishTask: (() => Promise<boolean>) | null;
}) {
  const { t } = useTranslation("drafts");
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  // Where focus goes once the editor has gone.
  const [focusOn, setFocusOn] = useState<"heading" | "edit" | null>(null);
  const [dirtyOf] = useState(() => (on: boolean) => {
    onDirty(draft.id, on);
  });
  const { send, save, discard } = useDraftActions(finishTask);
  const card = useCardProblem(draft.id, () => {
    onEditing(draft.id, false);
    setFocusOn("heading");
  });

  useEffect(() => {
    if (!focusOn) return;
    (focusOn === "edit" ? editButton : heading).current?.focus();
    setFocusOn(null);
  }, [focusOn]);
  useEffect(() => {
    if (!takeFocus) return;
    heading.current?.focus();
    onFocused();
  }, [takeFocus, onFocused]);

  const close = (to: "heading" | "edit") => {
    card.clear();
    onEditing(draft.id, false);
    setFocusOn(to);
  };
  const ask = (to: Asked["to"]) => () => {
    card.clear();
    setAsked({ to, seen: draft, finishesTask: finishTask !== null });
  };
  const open = draft.status === "DRAFT";
  // Until it is read again nothing is offered, so nothing is sent blindly.
  const trusted =
    !card.problem ||
    !(needsRead(card.problem) || card.problem.kind === "forbidden");
  const act = open && !editing && trusted;
  // Leaving the editor stores nothing, so it cannot make an unread message
  // trusted: what went wrong stays until the message is read.
  const leave = () => {
    if (trusted) {
      close("edit");
      return;
    }
    onEditing(draft.id, false);
    setFocusOn("heading");
    if (card.problem && needsRead(card.problem)) void card.load();
  };
  return (
    <article
      aria-labelledby={headingId}
      className="space-y-s2 rounded-[var(--radius-control)] border p-s2"
    >
      <CardHeading draft={draft} id={headingId} headingRef={heading} />
      {open && draft.quantitiesNow ? (
        <OldQuantities lines={draft.quantitiesNow} />
      ) : null}
      {editing ? (
        <DraftEditor
          draft={draft}
          label={t("editor.label", { kind: t(`kind.${draft.kind}`) })}
          save={save.mutateAsync}
          onDirty={dirtyOf}
          onSaved={() => {
            close("edit");
          }}
          onCancel={leave}
          onFailed={(error) => card.fail("save", error)}
        />
      ) : (
        <DraftBody draft={draft} subjectId={`${headingId}-subject`} />
      )}
      {card.problem ? (
        <CardAlert
          problem={card.problem}
          editing={editing}
          loading={card.loading}
          onLoad={() => {
            void card.load().then((read) => {
              if (read) close("heading");
            });
          }}
          onRetrySend={
            rights.send && sendingEnabled && open ? ask("send") : null
          }
        />
      ) : null}
      {finishTask && draft.status === "SENT" && !draft.quantitiesNow ? (
        <p className="fs-14 max-w-[72ch]">{t("next.markAsked")}</p>
      ) : null}
      <CardActions
        describedBy={`${headingId}-subject`}
        editRef={editButton}
        sendRef={sendButton}
        discardRef={discardButton}
        onEdit={
          act && rights.edit
            ? () => {
                card.clear();
                onEditing(draft.id, true);
                setFocusOn("heading");
              }
            : null
        }
        onSend={act && rights.send && sendingEnabled ? ask("send") : null}
        onDiscard={act && rights.edit ? ask("discard") : null}
      />
      <CardDialogs
        asked={asked}
        headingRef={heading}
        sendRef={sendButton}
        discardRef={discardButton}
        onSend={async (seen) => {
          await send
            .mutateAsync(seen)
            .catch((error: unknown) => card.fail("send", error));
        }}
        onDiscard={async (seen, reason) => {
          await discard
            .mutateAsync({ seen, reason })
            .catch((error: unknown) => card.fail("discard", error));
        }}
        onClose={() => {
          setAsked(null);
        }}
      />
    </article>
  );
}
