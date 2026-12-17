import { afterEach, describe, expect, it } from "vitest";
import { focusPage } from "./sparkFocus";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("focusPage", () => {
  it("puts focus on the page's main region, the skip link's target", () => {
    document.body.innerHTML =
      '<a id="x" href="#">x</a><main id="main" tabindex="-1"></main>';
    document.getElementById("x")?.focus();
    focusPage();
    expect(document.activeElement?.id).toBe("main");
  });
});
