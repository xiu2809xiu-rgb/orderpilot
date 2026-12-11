import { render, waitFor } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { PageWipe } from "./PageWipe";

function wipeName(): string {
  return document.querySelector(".dx-wipe-name")?.textContent ?? "";
}

describe("the name the page wipe carries before the page's text has loaded", () => {
  it("is empty, never the bare key, until the namespace arrives", async () => {
    expect(i18n.hasLoadedNamespace("directions-intake")).toBe(false);
    const router = createMemoryRouter(
      [
        {
          path: "/upload",
          element: <PageWipe />,
          handle: { crumb: "directions-intake:title" },
        },
      ],
      { initialEntries: ["/upload"] },
    );
    render(<RouterProvider router={router} />);
    expect(wipeName()).toBe("");

    await waitFor(() => {
      expect(wipeName()).toBe("Upload and review");
    });
  });
});
