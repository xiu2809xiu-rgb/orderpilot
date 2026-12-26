/** The text as it will leave. It is a text node: nothing in it is ever HTML. */
export function DraftText({ text }: { text: string }) {
  return (
    <p className="fs-14 max-w-[72ch] whitespace-pre-wrap [overflow-wrap:anywhere]">
      {text}
    </p>
  );
}
