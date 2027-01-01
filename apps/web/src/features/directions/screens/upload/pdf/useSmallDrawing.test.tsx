import { act, render, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { fakePdf } from "@/test/fakePdfjs";
import { must } from "@/test/must";
import { inTurn, type InTurn } from "./inTurn";
import type { PdfReady } from "./paper";
import * as lib from "./pdfjs";
import { useSmallDrawing } from "./useSmallDrawing";

async function opened(): Promise<PdfReady> {
  fakePdf.pages = [
    { width: 600, height: 800 },
    { width: 800, height: 600 },
  ];
  const pdf = await lib.openDocument(new ArrayBuffer(4)).promise;
  return { status: "ready", pdf, lib };
}

function Small({
  pdf,
  pageNo,
  turns,
}: {
  pdf: PdfReady;
  pageNo: number;
  turns: InTurn;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { width, height } = must(fakePdf.pages[pageNo - 1]);
  const page = { pageNo, widthPt: width, heightPt: height };
  const drawn = useSmallDrawing(canvas, { pdf, page, turns });
  return <canvas ref={canvas} data-drawn={drawn} />;
}

const canvas = () => must(document.querySelector("canvas"));
const isDrawn = () =>
  waitFor(() => {
    expect(canvas()).toHaveAttribute("data-drawn", "true");
  });

describe("the drawing of a small page", () => {
  it("is gone as soon as it is for another page, until that one is drawn", async () => {
    const pdf = await opened();
    const turns = inTurn();
    const view = render(<Small pdf={pdf} pageNo={1} turns={turns} />);
    await isDrawn();
    expect(canvas()).toMatchObject({ width: 56, height: 74 });
    fakePdf.holdRenders = true;
    view.rerender(<Small pdf={pdf} pageNo={2} turns={turns} />);
    expect(canvas()).toHaveAttribute("data-drawn", "false");
    expect(canvas()).toMatchObject({ width: 0, height: 0 });
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(2);
    });
    fakePdf.renders[1]?.finish();
    await isDrawn();
    expect(canvas()).toMatchObject({ width: 56, height: 42 });
  });

  it("asks nothing of the document when it went before its turn came", async () => {
    const pdf = await opened();
    const getPage = vi.spyOn(pdf.pdf, "getPage");
    const waiting: Parameters<InTurn>[0][] = [];
    const turns: InTurn = (job) => {
      waiting.push(job);
    };
    const view = render(<Small pdf={pdf} pageNo={1} turns={turns} />);
    expect(waiting).toHaveLength(1);
    view.unmount();
    await act(async () => {
      await waiting[0]?.();
    });
    expect(getPage).not.toHaveBeenCalled();
  });
});
