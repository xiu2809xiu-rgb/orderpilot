import { readFileSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { must } from "@/test/must";
import { Logo } from "./Logo";

// The client gave us its logo, so the app must show that drawing and not one of
// ours. This compares the file the app shows with the sheet the client sent.

const web = path.join(import.meta.dirname, "..", "..");
const svg = readFileSync(path.join(web, "public/spectra-mark.svg"), "utf8");
const sheet = readFileSync(
  path.join(web, "../../docs/design/brand/spectra-logos.pdf"),
).toString("latin1");

/** Every stream of the sheet, unpacked. A font's bytes are among them. */
const streams = sheet.split("endstream").flatMap((part) => {
  const start = /stream\r?\n/.exec(part);
  if (!start) return [];
  const body = part.slice(start.index + start[0].length);
  try {
    return [inflateSync(Buffer.from(body, "latin1")).toString("latin1")];
  } catch {
    return [];
  }
});

interface Shape {
  colour: string;
  points: [number, number][];
}

const byte = (part: string) =>
  Math.round(Number(part) * 255)
    .toString(16)
    .padStart(2, "0");

/** The shapes of the sheet that are made of straight lines only, with the page's y turned to point down. */
function sheetShapes(content: string): Shape[] {
  const shapes: Shape[] = [];
  let colour = "";
  let origin: [number, number] = [0, 0];
  let points: [number, number][] = [];
  let curved = false;
  for (const line of content.split(/\r?\n/)) {
    const words = line.trim().split(/\s+/);
    const op = words.at(-1);
    const n = words.slice(0, -1).map(Number);
    if (op === "rg") colour = `#${words.slice(0, 3).map(byte).join("")}`;
    else if (op === "cm") {
      origin = [must(n.at(-2)), must(n.at(-1))];
      points = [];
      curved = false;
    } else if (op === "m" || op === "l") {
      points.push([origin[0] + must(n[0]), -(origin[1] + must(n[1]))]);
    } else if (op === "c") curved = true;
    else if (op === "f" && !curved && points.length > 10) {
      shapes.push({ colour, points });
    }
  }
  return shapes;
}

/** The same points measured from the first shape's own corner, so that a place on a page does not matter. */
function fromCorner(shapes: Shape[]): Shape[] {
  const all = shapes.flatMap((shape) => shape.points);
  const left = Math.min(...all.map(([x]) => x));
  const top = Math.min(...all.map(([, y]) => y));
  return shapes.map(({ colour, points }) => ({
    colour,
    points: points.map(([x, y]) => [x - left, y - top]),
  }));
}

const drawn: Shape[] = [
  ...svg.matchAll(/<path fill="(#[0-9a-f]{6})" d="([^"]+)"/g),
].map((match) => ({
  colour: must(match[1]),
  points: [...must(match[2]).matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(
    (point) => [Number(point[1]), Number(point[2])],
  ),
}));

describe("Spectra's mark", () => {
  it("is the mark of the client's own logo sheet, point for point and in its colours", () => {
    const content = must(streams.find((text) => /[\d.]+ rg\r?\n/.test(text)));
    // The last two shapes are the mark on its own, at the right of the sheet.
    const original = fromCorner(sheetShapes(content).slice(-2));
    const ours = fromCorner(drawn);
    expect(ours.map((shape) => shape.colour)).toEqual(
      original.map((shape) => shape.colour),
    );
    ours.forEach((shape, index) => {
      const same = must(original[index]).points;
      expect(shape.points).toHaveLength(same.length);
      shape.points.forEach(([x, y], at) => {
        expect(x).toBeCloseTo(must(same[at])[0], 2);
        expect(y).toBeCloseTo(must(same[at])[1], 2);
      });
    });
  });

  it("comes from a sheet with nothing in it but the drawing: no thumbnail and no private data of the design program", () => {
    const everything = [sheet, ...streams].join("\n");
    for (const word of [
      "PieceInfo",
      "/Thumb",
      "AIPrivateData",
      "/LastModified",
    ]) {
      expect(everything, word).not.toContain(word);
    }
  });

  it("is one file for the app, the browser tab and the first loading screen", () => {
    const html = readFileSync(path.join(web, "index.html"), "utf8");
    expect(html).toContain('type="image/svg+xml" href="/spectra-mark.svg"');
    expect(html).toContain('src="/spectra-mark.svg"');
    const { container } = render(<Logo className="size-9" />);
    const image = must(container.querySelector("img"));
    expect(image).toHaveAttribute("src", "/spectra-mark.svg");
    // Decoration: the product's name is written beside it.
    expect(image).toHaveAttribute("alt", "");
    expect(image).toHaveClass("size-9");
  });
});
