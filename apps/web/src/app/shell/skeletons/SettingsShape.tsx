import { Bone } from "./Bone";
import { CardBones } from "./CardBones";
import { PageHeadBones } from "./PageHeadBones";

/** Settings while it loads: the head, the card with the list of sections (a row of pills on a phone), and two cards beside it. */
export function SettingsShape() {
  return (
    <div className="dx-sheet" aria-hidden="true">
      <PageHeadBones intro={false} date={false} />
      <div className="grid gap-s3 md:grid-cols-[15rem_minmax(0,1fr)]">
        <div className="flex gap-s2 self-start overflow-hidden md:flex-col md:rounded-(--radius-card) md:[border:var(--dx-card-border)] md:bg-(--dx-card-bg) md:p-3">
          {Array.from({ length: 6 }, (_, index) => (
            <Bone key={index} className="h-10 w-28 rounded-full md:w-full" />
          ))}
        </div>
        <div className="flex min-w-0 flex-col gap-s4">
          <CardBones lines={3} />
          <CardBones lines={2} />
        </div>
      </div>
    </div>
  );
}
