import type { Draft } from "@orderpilot/shared";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CardActions } from "./CardActions";
import { CardAlert } from "./CardAlert";
import { CardHeading } from "./CardHeading";
import { DiscardDialog } from "./DiscardDialog";
import { DraftBody } from "./DraftBody";
import { DraftEditor } from "./DraftEditor";
import { needsReload } from "./problems";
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
  editing,
  onEditing,
  onDirty,
  takeFocus,
  onFocused,
}: {
  draft: Draft;
  rights: DraftRights;
  editing: boolean;
  onEditing: (id: string, editing: boolean) => void;
  onDirty: (id: string, dirty: boolean) => void;
  /** A message just made: its heading takes focus. */
  takeFocus: boolean;
  onFocused: () => void;
}) {
  const { t } = useTranslation("drafts");
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  const [discarding, setDiscarding] = useState(false);
  // Where focus goes once the editor or a dialog has gone.
  const after = useRef<"heading" | "button">("button");
  const [focusOn, setFocusOn] = useState<"heading" | "edit" | null>(null);
  const [dirtyOf] = useState(() => (on: boolean) => {
    onDirty(draft.id, on);
  });
  const { save, discard } = useDraftActions();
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
  const open = draft.status === "DRAFT";
  // Until it is read again nothing is offered, so nothing is sent blindly.
  const trusted =
    !card.problem ||
    !(needsReload(card.problem.kind) || card.problem.kind === "forbidden");
  const act = open && !editing && trusted;
  return (
    <article
      aria-labelledby={headingId}
      className="space-y-s2 rounded-[var(--radius-control)] border p-s2"
    >
      <CardHeading draft={draft} id={headingId} headingRef={heading} />
      {editing ? (
        <DraftEditor
          draft={draft}
          label={t("editor.label", { kind: t(`kind.${draft.kind}`) })}
          save={save.mutateAsync}
          onDirty={dirtyOf}
          onSaved={() => {
            close("edit");
          }}
          onCancel={() => {
            close("edit");
          }}
          onFailed={(error) => card.fail("save", error)}
        />
      ) : (
        <DraftBody draft={draft} subjectId={`${headingId}-subject`} />
      )}
      {card.problem ? (
        <CardAlert
          problem={card.problem}
          loading={card.loading}
          onLoad={() => {
            void card.load().then((read) => {
              if (read) close("heading");
            });
          }}
        />
      ) : null}
      <CardActions
        describedBy={`${headingId}-subject`}
        editRef={editButton}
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
        onDiscard={
          act && rights.edit
            ? () => {
                card.clear();
                after.current = "button";
                setDiscarding(true);
              }
            : null
        }
      />
      {discarding ? (
        <DiscardDialog
          subject={draft.subject}
          onClose={() => {
            setDiscarding(false);
          }}
          onDiscard={async (reason) => {
            await discard
              .mutateAsync({ seen: draft, reason })
              .catch((error: unknown) => card.fail("discard", error));
            after.current = "heading";
            setDiscarding(false);
          }}
          returnTo={() =>
            after.current === "heading"
              ? heading.current
              : discardButton.current
          }
        />
      ) : null}
    </article>
  );
}
