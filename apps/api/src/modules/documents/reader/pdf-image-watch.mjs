// Tells a page whose image pdf.js left out from a page that has none. pdf.js
// drops an image it will not decode (over the size cap, no size, undecodable)
// and carries on: the operator list then holds no image operator and the page
// looks blank. The only trace is a warning it prints, so the warnings printed
// while one page's operators are built are read here. Nothing else is kept.

const TOO_LARGE = /^Warning: Image exceeded maximum allowed size/;
const LOST =
  /^Warning: (?:Image dimensions are missing|Unable to decode (?:inline )?image)/;

/**
 * Runs `work`, and counts the images pdf.js gave up on while it ran.
 * The console is put back whatever happens. One page at a time: it is not
 * for two overlapping calls.
 *
 * @template T
 * @param {() => Promise<T>} work
 * @returns {Promise<{ value: T, tooLarge: number, lost: number }>}
 */
export async function watchImages(work) {
  const counts = { tooLarge: 0, lost: 0 };
  const names = ["warn", "log", "info"];
  const original = names.map((name) => console[name]);
  for (const name of names) {
    console[name] = (...parts) => {
      const text = String(parts[0] ?? "");
      if (TOO_LARGE.test(text)) counts.tooLarge += 1;
      else if (LOST.test(text)) counts.lost += 1;
    };
  }
  try {
    const value = await work();
    return { value, ...counts };
  } finally {
    names.forEach((name, at) => {
      console[name] = original[at];
    });
  }
}
