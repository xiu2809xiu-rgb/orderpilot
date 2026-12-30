import { act } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import {
  decidedVendor,
  notPrinted,
  ownPaper,
  payeeDetail,
  payeeView,
  servePayee,
  serveVendors,
} from "./payeeHarness";
import { mountPayee, press, said } from "./payeeMount";
import { loadWords, screen, signIn, waitFor } from "./reviewMount";
import { SUPPORT_ID } from "./reviewHarness";

beforeAll(loadWords);
afterEach(() => {
  signIn(null);
});

const STRANGER = SUPPORT_ID.replace(/4$/, "9");
const card = () => document.getElementById("document-payee-card");
const names = () =>
  screen
    .queryAllByRole("button")
    .map((one) => one.getAttribute("aria-label") ?? one.textContent)
    .filter((name) => name !== "Why is this hidden?");

describe("our own proforma invoice", () => {
  it("asks nothing when the page itself says that Spectra gets paid, and lets a person say otherwise", async () => {
    servePayee(ownPaper());
    mountPayee();
    expect(
      await screen.findByText(
        "The page asks the customer to pay Spectra, so this is Spectra's own proforma invoice.",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Who gets paid" }),
    ).toBeVisible();
    expect(names()).toEqual(["It is a vendor's"]);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("has nothing to press once the document is confirmed", async () => {
    servePayee(ownPaper());
    mountPayee({ canDecide: false, confirmed: true });
    expect(
      await screen.findByText(/^The page asks the customer/),
    ).toBeVisible();
    expect(names()).toEqual([]);
  });

  it("goes to the vendor's form and back, with focus on what took the button's place", async () => {
    servePayee(ownPaper());
    serveVendors();
    const { user } = mountPayee();
    await user.click(await press("It is a vendor's"));
    expect(
      screen.getByRole("form", { name: "The vendor that gets paid" }),
    ).toBeVisible();
    expect(card()).toHaveFocus();
    // The page does not bill Spectra, so nothing says that it does.
    expect(screen.queryByText(/This page bills Spectra/)).toBeNull();
    await user.click(await press("Cancel"));
    expect(screen.queryByRole("form")).toBeNull();
    expect(await press("It is a vendor's")).toHaveFocus();
  });
});

describe("a page that does not say whose paper it is", () => {
  const unknown = () => payeeView({ suggested: null, printedName: null });

  it("asks, and says why", async () => {
    servePayee(unknown());
    mountPayee();
    expect(
      await screen.findByText(
        "OrderPilot cannot tell from the page whose proforma invoice this is.",
      ),
    ).toBeVisible();
    expect(names()).toEqual(["Spectra's own", "A vendor's"]);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("asks to look at the page when only a model read from a picture that Spectra gets paid", async () => {
    servePayee(payeeView({ suggested: "OWN", printedName: null }));
    mountPayee();
    expect(
      await screen.findByText(
        "An AI read from the picture that Spectra gets paid. Look at the page before you answer.",
      ),
    ).toBeVisible();
    expect(names()).toEqual(["Spectra's own", "A vendor's"]);
  });

  it("saves Spectra's own with the version the page holds, says who decided, and moves focus to Change", async () => {
    const stand = servePayee(unknown());
    const { user } = mountPayee();
    await user.click(await press("Spectra's own"));
    const change = await press("Change who gets paid");
    expect(stand.bodies).toEqual([{ issuer: "OWN", documentVersion: 1 }]);
    expect(
      screen.getByText(
        /^This is Spectra's own proforma invoice\. Decided by you, /,
      ),
    ).toBeVisible();
    expect(said()).toBe("Saved: Spectra gets paid.");
    await waitFor(() => {
      expect(change).toHaveFocus();
    });
    // Our own account is not compared with anything.
    expect(screen.queryByText(/bank details/)).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("sends one answer when the button is pressed twice", async () => {
    const stand = servePayee(unknown());
    mountPayee();
    const own = await press("Spectra's own");
    act(() => {
      own.click();
      own.click();
    });
    await press("Change who gets paid");
    expect(stand.bodies).toHaveLength(1);
  });

  it("turns the other answers off while one is being saved", async () => {
    const stand = servePayee(unknown());
    const { user } = mountPayee();
    await user.click(await press("Spectra's own"));
    await user.click(await press("Change who gets paid"));
    let answer: () => void = () => undefined;
    stand.wait = new Promise((resolve) => {
      answer = resolve;
    });
    await user.click(await press("Spectra's own"));
    expect(await press("Spectra's own")).toHaveAttribute("aria-busy", "true");
    for (const name of ["A vendor's", "Cancel"]) {
      expect(await press(name)).toBeDisabled();
    }
    answer();
    expect(await press("Change who gets paid")).toBeEnabled();
    expect(stand.bodies).toHaveLength(2);
  });

  it("asks again when an answer is changed, and Cancel keeps the one that stands", async () => {
    const stand = servePayee(unknown());
    const { user } = mountPayee();
    await user.click(await press("Spectra's own"));
    await user.click(await press("Change who gets paid"));
    expect(screen.getByText("Whose proforma invoice is this?")).toBeVisible();
    expect(names()).toEqual(["Spectra's own", "A vendor's", "Cancel"]);
    expect(await press("Spectra's own")).toHaveFocus();
    await user.click(await press("Cancel"));
    expect(await press("Change who gets paid")).toHaveFocus();
    expect(stand.bodies).toHaveLength(1);
  });

  it("goes on with the vendor when the server knows that the page bills Spectra", async () => {
    const stand = servePayee(unknown());
    serveVendors();
    const { user } = mountPayee();
    await user.click(await press("Spectra's own"));
    await user.click(await press("Change who gets paid"));
    // Meanwhile somebody corrected the customer to Spectra.
    stand.fail = {
      status: 400,
      code: "VALIDATION_FAILED",
      details: [{ path: "issuer", message: "made_out_to_us" }],
    };
    stand.payee = { ...stand.payee, suggested: "VENDOR", left: true };
    await user.click(await press("Spectra's own"));
    expect(
      await screen.findByRole("form", { name: "The vendor that gets paid" }),
    ).toBeVisible();
    // The reason stays, now that the form has taken the question's place.
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This page bills Spectra, so it cannot be Spectra's own proforma invoice. Choose the vendor.",
    );
    expect(screen.queryByRole("button", { name: "Spectra's own" })).toBeNull();
    await waitFor(() => {
      expect(card()).toHaveFocus();
    });
  });

  it("says that the document was changed elsewhere, shows what is true now, and takes the next answer", async () => {
    const stand = servePayee(unknown());
    const { user } = mountPayee();
    const own = await press("Spectra's own");
    stand.payee = { ...stand.payee, documentVersion: 5 };
    await user.click(own);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This document was changed elsewhere. Here is its current state.",
    );
    expect(await press("Spectra's own")).toHaveFocus();
    await user.click(await press("Spectra's own"));
    await press("Change who gets paid");
    expect(stand.bodies.map((body) => body.documentVersion)).toEqual([1, 5]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says a fault in the app's words with its trace id, and keeps the question", async () => {
    const stand = servePayee(unknown());
    stand.fail = { status: 500, code: "INTERNAL_ERROR" };
    const { user } = mountPayee();
    await user.click(await press("Spectra's own"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("trace-payee-1");
    expect(alert).not.toHaveTextContent("server words");
    expect(await press("Spectra's own")).toHaveFocus();
  });

  it("drops the refusal of Spectra's own once a person goes on with a vendor", async () => {
    const stand = servePayee(unknown());
    serveVendors();
    stand.fail = { status: 500, code: "INTERNAL_ERROR" };
    const { user } = mountPayee();
    await user.click(await press("Spectra's own"));
    expect(await screen.findByRole("alert")).toBeVisible();
    await user.click(await press("A vendor's"));
    expect(
      await screen.findByRole("form", { name: "The vendor that gets paid" }),
    ).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("a vendor's proforma invoice, once somebody said into which account", () => {
  it("shows the vendor, how each detail was given and that they are the ones on record, with every value hidden", async () => {
    servePayee(decidedVendor());
    mountPayee();
    expect(await screen.findByText("V-0001")).toBeVisible();
    expect(screen.getByText(/Norvale Distribution/)).toBeVisible();
    // 04:00 UTC, in Singapore time.
    expect(
      screen.getByText(/^Decided by you, 27 Dec 2026, 12:00\spm\.$/),
    ).toBeVisible();
    const given = screen
      .getAllByRole("definition")
      .map((one) => one.textContent);
    expect(given).toEqual([
      expect.stringMatching(/as printed$/),
      expect.stringMatching(/as printed$/),
      "not on the page",
    ]);
    expect(screen.getAllByRole("img", { name: "Hidden" })).toHaveLength(2);
    expect(screen.getByText("Same bank details")).toBeVisible();
    expect(
      screen.getByText(
        "The bank details given for this document are the ones on record for this vendor.",
      ),
    ).toBeVisible();
    expect(screen.queryByText("Payments on hold")).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("says why a bank detail is hidden", async () => {
    servePayee(decidedVendor());
    const { user } = mountPayee();
    const [why] = await screen.findAllByRole("button", {
      name: "Why is this hidden?",
    });
    await user.click(must(why));
    expect(
      (await screen.findAllByText(/^Bank details are hidden unless/)).length,
    ).toBeGreaterThan(0);
  });

  it("shows the last four characters to a role that may see them", async () => {
    const view = decidedVendor();
    servePayee({
      ...view,
      details: view.details.map((detail) =>
        detail.key === "bankAccountNo" && detail.value
          ? {
              ...detail,
              value: { ...detail.value, masked: false, value: "...4471" },
            }
          : detail,
      ),
    });
    mountPayee({ role: "FINANCE", canDecide: false });
    expect(await screen.findByText("...4471")).toBeVisible();
    expect(names()).toEqual([]);
  });

  it("names one detail that differs, and says what confirming the document will do", async () => {
    servePayee(
      decidedVendor({
        check: { outcome: "differs", differingFields: ["bankAccountNo"] },
      }),
    );
    mountPayee();
    expect(await screen.findByText("Different bank details")).toBeVisible();
    expect(
      screen.getByText(
        "The account number is not the one on record for this vendor. When you confirm the document, this vendor's payments go on hold until Finance and a second approver have cleared the change.",
      ),
    ).toBeVisible();
  });

  it("names more than one in a sentence, and once the document is confirmed says the hold instead of what will happen", async () => {
    servePayee(
      decidedVendor({
        check: {
          outcome: "differs",
          differingFields: ["bankAccountNo", "swiftCode", "iban"],
        },
        openHolds: 1,
      }),
    );
    mountPayee({ canDecide: false, confirmed: true });
    expect(
      await screen.findByText(
        "The account number, SWIFT code, and IBAN are not the ones on record for this vendor.",
      ),
    ).toBeVisible();
    expect(screen.getByText("Payments on hold")).toBeVisible();
    expect(
      screen.getByText(
        "This vendor's payments are on hold until Finance and a second approver have cleared its bank details.",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/When you confirm/)).toBeNull();
    expect(names()).toEqual([]);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("says that there was nothing to compare on a page without bank details", async () => {
    servePayee(
      decidedVendor({
        details: [
          notPrinted("bankAccountNo"),
          notPrinted("swiftCode"),
          notPrinted("iban"),
        ].map((detail) => ({ ...detail, given: "NONE" as const })),
        check: { outcome: "no-details", differingFields: [] },
      }),
    );
    mountPayee();
    expect(await screen.findByText("No bank details")).toBeVisible();
    expect(
      screen.getByText(
        "This page gives no bank details, so there was nothing to compare.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("img", { name: "Hidden" })).toBeNull();
  });

  it("says that somebody else decided, when somebody else did", async () => {
    const view = decidedVendor();
    servePayee({
      ...view,
      decision: { ...must(view.decision), decidedById: STRANGER },
    });
    mountPayee();
    expect(await screen.findByText("V-0001")).toBeVisible();
    expect(screen.queryByText(/^Decided by you, /)).toBeNull();
    expect(screen.getByText(/^Decided by another person, /)).toBeVisible();
  });

  it("opens the vendor's form when a paper that bills Spectra is changed, and never offers Spectra's own", async () => {
    servePayee(decidedVendor());
    serveVendors();
    const { user } = mountPayee();
    await user.click(await press("Change who gets paid"));
    expect(
      screen.getByRole("form", { name: "The vendor that gets paid" }),
    ).toBeVisible();
    expect(card()).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Spectra's own" })).toBeNull();
    expect(
      screen.getByRole("combobox", { name: /Vendor in Business Central/ }),
    ).toHaveValue("V-0001  Norvale Distribution");
  });
});

describe("who may answer, and when", () => {
  it.each([
    ["the page says nothing", null],
    ["the page bills Spectra", "VENDOR"],
  ] as const)(
    "tells a reader that nobody has answered, with nothing to press, when %s",
    async (_, suggested) => {
      servePayee(payeeView({ suggested }));
      mountPayee({ canDecide: false });
      expect(
        await screen.findByText("Nobody has said who gets paid."),
      ).toBeVisible();
      expect(names()).toEqual([]);
      expect(screen.queryByRole("form")).toBeNull();
    },
  );
});

describe("a question that cannot be asked", () => {
  it("shows that it is loading, then the answer", async () => {
    servePayee(ownPaper());
    mountPayee();
    expect(
      screen.getByRole("heading", { name: "Who gets paid" }),
    ).toBeVisible();
    expect(card()?.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(await press("It is a vendor's")).toBeVisible();
    expect(card()?.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("says so with a trace id, and Try again shows the question and takes focus to it", async () => {
    const stand = servePayee(payeeView({ suggested: null }));
    stand.failAsk = 500;
    const { user } = mountPayee();
    const again = await press("Try again");
    expect(screen.getByText("trace-payee-1")).toBeVisible();
    stand.failAsk = null;
    await user.click(again);
    expect(await press("Spectra's own")).toBeVisible();
    await waitFor(() => {
      expect(card()).toHaveFocus();
    });
    expect(stand.asked).toBe(2);
  });
});

describe("a bank detail that the page prints", () => {
  it("is never shown before an answer either", async () => {
    servePayee(
      payeeView({
        details: [payeeDetail("bankAccountNo"), notPrinted("iban")],
      }),
    );
    serveVendors();
    mountPayee();
    await screen.findByRole("form", { name: "The vendor that gets paid" });
    expect(screen.getAllByRole("img", { name: "Hidden" })).toHaveLength(1);
    expect(
      screen.getByText("Check the numbers on the page itself."),
    ).toBeVisible();
  });
});
