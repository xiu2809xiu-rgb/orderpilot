import { helpTopic, type HelpTopic } from "@orderpilot/shared";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useSearchParams } from "react-router";
import { helpLinkId } from "./HelpTopicLinks";

interface HelpMoves {
  /** The page that the address asks for, or none for the list of all pages. */
  readonly topic: HelpTopic | undefined;
  /** The page that was open before, for the way back into the list. */
  readonly before: HelpTopic | undefined;
  /** For the heading of the page. */
  readonly title: RefObject<HTMLHeadingElement | null>;
}

/**
 * Which page of the guide is open (`?section=help&topic=theme`), and what the
 * browser does by itself between two real pages: the keyboard goes on from the
 * new title, and back in the list from the link that was read. Not when
 * something else has the focus, as Spark's panel has when a chip in it was
 * pressed: then the title is only brought into sight.
 */
export function useHelpTopic(): HelpMoves {
  const [params] = useSearchParams();
  const topic = helpTopic(params.get("topic") ?? "");
  const [shown, setShown] = useState(topic);
  const [before, setBefore] = useState<HelpTopic>();
  if (topic !== shown) {
    setShown(topic);
    setBefore(shown);
  }
  const title = useRef<HTMLHeadingElement>(null);
  const seen = useRef(topic);
  useEffect(() => {
    const left = seen.current;
    if (left === topic) return;
    seen.current = topic;
    title.current?.scrollIntoView({ block: "nearest" });
    if (document.activeElement !== document.body) return;
    const goOn =
      title.current ??
      (left === undefined
        ? null
        : document.getElementById(helpLinkId(left.id)));
    goOn?.focus();
  }, [topic]);
  return { topic, before, title };
}
