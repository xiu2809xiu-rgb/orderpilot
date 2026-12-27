import { Bone } from "./Bone";

/**
 * Home while it loads: the greeting, the task in hand with its button, the few
 * after it, and the button that starts an order, each where Home will have it.
 * The role is not known here without loading the page's code, so this is the
 * shape most roles have.
 */
export function HomeShape() {
  return (
    <div className="dx-sheet @container" aria-hidden="true">
      <Bone className="h-6 w-56 max-w-full" />
      <Bone className="mt-1.5 h-4 w-44" />
      <div className="mt-9 ms-7 mb-12 @2xl:ms-43">
        <Bone className="h-7 w-3/4 max-w-xl" />
        <Bone className="mt-4 h-4 w-1/2 max-w-xs" />
        <Bone className="mt-5 h-10 w-36" />
        {Array.from({ length: 4 }, (_, index) => (
          <Bone key={index} className="mt-6 h-4 w-1/2" />
        ))}
      </div>
      <Bone className="h-12 w-44" />
    </div>
  );
}
