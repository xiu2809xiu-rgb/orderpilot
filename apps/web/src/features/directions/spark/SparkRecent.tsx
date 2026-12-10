import type { SparkMessage } from "@orderpilot/shared";
import { MessagesSquare } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { sparkRead } from "@/lib/api/generated/endpoints/spark/spark";
import { SparkProblem } from "./SparkProblem";
import { useRecentConversations } from "./useRecentConversations";

interface SparkRecentProps {
  /** A stored conversation was read: show it, and go on in it. */
  onOpen: (conversationId: string, messages: readonly SparkMessage[]) => void;
}

/**
 * The person's recent conversations, under the welcome. Each is a real button
 * that reads the conversation with its messages and opens it. Nothing is shown
 * for a person who has none yet; a list that cannot be read says so and can
 * be asked for again.
 */
export function SparkRecent({ onOpen }: SparkRecentProps) {
  const { t } = useTranslation("directions-spark");
  const list = useRecentConversations();
  const [opening, setOpening] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const open = (id: string) => {
    setOpening(id);
    setFailed(false);
    sparkRead(id).then(
      ({ data }) => {
        onOpen(data.conversation.id, data.messages);
        // A conversation with no messages leaves this list on screen, so it
        // must not stay locked; when the thread takes over this is a no-op.
        setOpening(null);
      },
      () => {
        setOpening(null);
        setFailed(true);
      },
    );
  };

  if (list.isPending) {
    return (
      <div role="status" className="flex flex-col gap-2 px-5">
        <span className="sr-only">{t("recent.loading")}</span>
        <Skeleton className="h-11 w-full" />
      </div>
    );
  }
  if (list.isError) {
    return (
      <div className="px-5">
        <SparkProblem
          text={t("recent.error")}
          onRetry={() => {
            void list.refetch();
          }}
        />
      </div>
    );
  }
  const items = list.data.data;
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="spark-recent-title"
      className="flex flex-col gap-2 px-5 pb-4"
    >
      <h3
        id="spark-recent-title"
        className="fs-12 font-medium text-muted-foreground"
      >
        {t("recent.title")}
      </h3>
      <ul className="flex flex-col gap-2">
        {items.map((conversation) => {
          const title = conversation.title ?? t("recent.untitled");
          return (
            <li key={conversation.id}>
              <button
                type="button"
                disabled={opening !== null}
                aria-label={t("recent.open", { title })}
                onClick={() => {
                  open(conversation.id);
                }}
                className="fs-14 flex min-h-11 w-full items-center gap-3 border border-border bg-card px-3 py-2 text-left text-foreground outline-none hover:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                style={{ borderRadius: "var(--radius-card)" }}
              >
                <MessagesSquare
                  aria-hidden="true"
                  className="size-4 shrink-0 text-ring"
                />
                <span className="min-w-0 flex-1 truncate">{title}</span>
                <span className="fs-12 shrink-0 text-muted-foreground">
                  {t("recent.messages", { count: conversation.messageCount })}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {opening !== null ? (
        <p role="status" className="fs-12 text-muted-foreground">
          {t("recent.opening")}
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="fs-12 text-muted-foreground">
          {t("recent.openError")}
        </p>
      ) : null}
    </section>
  );
}
