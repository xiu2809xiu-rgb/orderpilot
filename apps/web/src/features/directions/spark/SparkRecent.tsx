import type { SparkMessage } from "@orderpilot/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
// A direct path: the panel is a chunk of its own, and the barrel would put every shared part in it.
import { RelativeTime } from "@/components/common/RelativeTime";
import { Skeleton } from "@/components/ui/skeleton";
import { sparkRead } from "@/lib/api/generated/endpoints/spark/spark";
import { SparkProblem } from "./SparkProblem";
import { useRecentConversations } from "./useRecentConversations";

interface SparkRecentProps {
  /** A stored conversation was read: show it, and go on in it. */
  onOpen: (conversationId: string, messages: readonly SparkMessage[]) => void;
}

/**
 * The person's recent conversations, under the questions. Each is a real button
 * that reads the conversation with its messages and opens it, and says when it
 * was last used. Nothing is shown for a person who has none yet; a list that
 * cannot be read says so and can be asked for again.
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
      <div role="status">
        <span className="sr-only">{t("recent.loading")}</span>
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  if (list.isError) {
    return (
      <SparkProblem
        text={t("recent.error")}
        onRetry={() => {
          void list.refetch();
        }}
      />
    );
  }
  const items = list.data.data;
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="spark-recent-title"
      className="flex flex-col gap-1"
    >
      <h3
        id="spark-recent-title"
        className="fs-14 font-semibold text-foreground"
      >
        {t("recent.title")}
      </h3>
      {/* The rows reach past the words by their own padding, so the words keep the panel's left edge. */}
      <ul className="-mx-2.5">
        {items.map((conversation) => {
          const title = conversation.title ?? t("recent.untitled");
          return (
            <li key={conversation.id}>
              <button
                type="button"
                disabled={opening !== null}
                onClick={() => {
                  open(conversation.id);
                }}
                className="fs-14 flex min-h-10 w-full items-center justify-between gap-4 rounded-sm px-2.5 text-left text-foreground outline-none hover:bg-(--dx-hover-bg) focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 pointer-coarse:min-h-11"
              >
                <span className="min-w-0 truncate">
                  <span className="sr-only">{t("recent.open")}</span> {title}
                </span>{" "}
                <span className="fs-12 shrink-0 text-muted-foreground">
                  <RelativeTime value={conversation.updatedAt} />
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
