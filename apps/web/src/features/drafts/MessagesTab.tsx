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
import { useCreateDraft, type Choice } from "./useCreateDraft";
import { useDraftRights } from "./useDraftRights";
import { useLeaveGuard } from "./useLeaveGuard";
import { useMessages } from "./useMessages";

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
  const { task } = useOrderAction(orderNo);
  const heading = useRef<HTMLHeadingElement>(null);
  const [asking, setAsking] = useState<DraftKind | null>(null);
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

  const sendingEnabled = messages.list.data?.meta.sendingEnabled ?? true;
  return (
    <div className="space-y-s3" onFocusCapture={rememberField}>
      <MessagesNotes
        detail={detail}
        rights={rights}
        sendingEnabled={sendingEnabled}
        headingRef={heading}
        onNew={() => {
          setAsking("CUSTOMER_ORDER_UPDATE");
        }}
        onRevise={() => {
          setAsking("CUSTOMER_REVISE_PO");
        }}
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
            markAsked={
              draft.kind === "CUSTOMER_REVISE_PO" &&
              task?.kind === "REQUEST_PO_REVISION"
            }
          />
        )}
      </MessageList>
      {asking ? (
        <NewMessageDialog
          initial={asking}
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
