import { render } from "@testing-library/react";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { Bone } from "@/app/shell/skeletons/Bone";
import { meltWhatGoes } from "./melt";
import { melt } from "./placeholderRef";
import { Skeleton } from "./skeleton";

// Which blocks the fade is told of. What it makes of them stands in melt.test.tsx.
vi.mock("./melt");

/** The blocks that stood each time one went, by their names. */
let told: string[][];

beforeAll(async () => {
  await melt.load();
});

beforeEach(() => {
  told = [];
  vi.mocked(meltWhatGoes).mockImplementation((standing) => {
    told.push([...standing.keys()].map((block) => block.className));
  });
});

const names = (blocks: string[]) =>
  blocks.map((name) => /block-\w+/.exec(name)?.[0]);

it("tells of every block that stands when one goes, and forgets the one that went", () => {
  const { rerender, unmount } = render(
    <>
      <Skeleton key="a" className="block-a" />
      <Bone key="b" className="block-b" />
    </>,
  );
  expect(told).toEqual([]);
  rerender(<Bone key="b" className="block-b" />);
  unmount();
  expect(told.map(names)).toEqual([["block-a", "block-b"], ["block-b"]]);
});
