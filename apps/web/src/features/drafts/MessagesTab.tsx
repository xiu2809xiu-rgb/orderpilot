import type { DraftKind } from "@orderpilot/shared";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOrdersOne } from "@/lib/api/generated/endpoints/orders/orders";
import { useOrderAction } from "@/features/directions/screens/order/useOrderAction";
import { CreatingCards } from "./CreatingCards";
import { DraftCard } from "./DraftCard";
import { LeaveDialog } from "./LeaveDialog";
import { MessageList } from "./MessageList";
import { MessagesNotes } from "./MessagesNotes";
import { NewMessageDialog } from "./NewMessageDialog";
import { useAskByAddress } from "./useAskByAddress";
import { useCreateDraft, type Choice } from "./useCreateDraft";
import { useDraftRights } from "./useDraftRights";
import { useFinishAsked } from "./useFinishAsked";
import { useLeaveGuard } from "./useLeaveGuard";
import { useMessages } from "./useMessages";

const REQUEST = "CUSTOMER_REVISE_PO" satisfies DraftKind;

/** A person who is typing, or has a dialog open, keeps their place. */
function isBusyElsewhere(): boolean {
  const active = document.activeElement;
  return !!active?.closest("input, textarea, [role='dialog']");
}

/**
 * The messages to the customer of one order: start one, read it, change it and
 * send it (to the test inbox only). Loaded when the tab is first opened, with
 * every word it needs, so nothing inside waits for words later and drops what
 * a person typed.
 */
export default function MessagesTab({ orderNo }: { orderNo: string }) {
  const { t } = useTranslation(["drafts", "form", "components", "common"]);
  const order = useOrdersOne(orderNo, { query: { retryOnMount: false } });
  const detail = order.data?.data;
  const rights = useDraftRights();
  const messages = useMessages(orderNo);
  const { create, attempts, dismiss } = useCreateDraft(orderNo);
  const { setDirty, blocker, rememberField, lastField } = useLeaveGuard();
  const { task, coming: taskComing } = useOrderAction(orderNo);
  const finishAsked = useFinishAsked(task);
  const heading = useRef<HTMLHeadingElement>(null);
  /** The question on screen: about any message, or about the one asked for. */
  const [asking, setAsking] = useState<"any" | typeof REQUEST | null>(null);
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set());
  const [focusId, setFocusId] = useState<string | null>(null);

  const onEditing = useCallback((id: string, on: boolean) => {
    setEditing((held) => {
      const next = new Set(held);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const onFocused = useCallback(() => {
    setFocusId(null);
  }, []);

  const start = (choice: Choice) => {
    create.mutate(choice, {
      // Called only while the tab is open: a person who left finds it in the list.
      onSuccess: ({ data }) => {
        if (messages.page !== 1) messages.setPage(1);
        const stays = !isBusyElsewhere();
        if (choice.mode === "blank") onEditing(data.id, true);
        if (stays) setFocusId(data.id);
      },
    });
  };

  // Open or sent, with the quantities of today: the customer needs no other.
  const requests = messages.list.data?.data.filter(
    (one) =>
      one.kind === REQUEST &&
      one.status !== "DISCARDED" &&
      one.quantitiesNow === null,
  );
  const askRevisedPo = () => {
    // One is enough: one that is still open is read and sent instead.
    const open = requests?.find((one) => one.status === "DRAFT");
    if (open) setFocusId(open.id);
    else setAsking(REQUEST);
  };
  const requestComes = attempts.some(
    ({ status, choice }) => status === "pending" && choice?.kind === REQUEST,
  );
  useAskByAddress(!messages.list.isPending, () => {
    if (!rights.create) return;
    // The pressed link may be far above, or on another page. The question gives
    // the focus back to here, where the message comes.
    heading.current?.focus();
    if (!requestComes) askRevisedPo();
  });

  const sendingEnabled = messages.list.data?.meta.sendingEnabled ?? true;
  return (
    <div className="space-y-s3" onFocusCapture={rememberField}>
      <MessagesNotes
        detail={detail}
        rights={rights}
        sendingEnabled={sendingEnabled}
        headingRef={heading}
        // The task has its own button at the top of the page.
        offersRequest={
          !messages.list.isPending &&
          !taskComing &&
          !finishAsked &&
          !requests?.length
        }
        hasTask={finishAsked !== null}
        onNew={() => {
          setAsking("any");
        }}
        onRevise={askRevisedPo}
      />
      <MessageList
        messages={messages}
        emptyText={t(rights.create ? "emptyNext" : "empty")}
        writing={attempts.some((attempt) => attempt.status === "pending")}
        onPage={(next) => {
          // The list gives way to its skeleton, and the pressed button with it.
          heading.current?.focus();
          messages.setPage(next);
        }}
        creating={
          <CreatingCards
            attempts={attempts}
            onStart={(choice) => {
              heading.current?.focus();
              start(choice);
            }}
            onDismiss={(id) => {
              dismiss(id);
              heading.current?.focus();
            }}
          />
        }
      >
        {(draft) => (
          <DraftCard
            key={draft.id}
            draft={draft}
            rights={rights}
            sendingEnabled={sendingEnabled}
            editing={editing.has(draft.id)}
            onEditing={onEditing}
            onDirty={setDirty}
            takeFocus={focusId === draft.id}
            onFocused={onFocused}
            finishTask={draft.kind === REQUEST ? finishAsked : null}
          />
        )}
      </MessageList>
      {asking ? (
        <NewMessageDialog
          about={asking === "any" ? null : asking}
          onClose={() => {
            setAsking(null);
          }}
          onChoose={(kind, mode) => {
            setAsking(null);
            start({ kind, mode });
          }}
        />
      ) : null}
      <LeaveDialog
        blocker={blocker}
        returnTo={() => lastField() ?? heading.current}
      />
    </div>
  );
}
