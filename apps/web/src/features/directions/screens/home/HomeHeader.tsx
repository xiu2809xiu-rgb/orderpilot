import { formatLongDay } from "@/lib/format";
import { opticalStyle } from "@/lib/opticalEdge";

/**
 * The head of Home: the greeting and the date, small, because the first thing
 * to look at is the task under them.
 */
export function HomeHeader({ title }: { title: string }) {
  return (
    <header className="dx-page-head">
      <h1
        className="dx-title home-greeting optical-start"
        style={opticalStyle(title)}
      >
        {title}
      </h1>
      <p className="dx-title-context">{formatLongDay(new Date())}</p>
    </header>
  );
}
