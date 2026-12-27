import { act, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { anyFormDirty } from "@/lib/dirty-forms";
import { axeViolations } from "@/test/axe";
import {
  decidedVendor,
  notPrinted,
  payeeDetail,
  payeeView,
  servePayee,
  serveVendors,
  unclear,
} from "./payeeHarness";
import { ELSEWHERE, mountPayee, press, said } from "./payeeMount";
import { loadWords, screen, signIn, waitFor } from "./reviewMount";

beforeAll(loadWords);
afterEach(() => {
  signIn(null);
});

const SAVE = "Save who gets paid";
const vendor = () =>
  screen.findByRole("combobox", { name: /Vendor in Business Central/ });
const like = () => press("Use vendor V-0001 Norvale Distribution");
const typeInstead = (what: string) => press(`Type it instead: ${what}`);

describe("which vendor gets paid", () => {
  it("shows the name the page prints beside the vendors like it, and picks none by itself", async () => {
    servePayee();
    serveVendors();
    mountPayee();
    expect(
      await screen.findByText(
        "This page bills Spectra, so it is a vendor's proforma invoice.",
      ),
    ).toBeVisible();
    await like();
    expect(
      screen.getByText(
        "The page names Norvale Distribution. Check the number before you use one of these.",
      ),
    ).toBeVisible();
    expect(await vendor()).toHaveValue("");
    // There is no other answer to go back to.
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("saves the common case in two presses: the vendor, then Save, with everything as printed", async () => {
    const stand = servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await like());
    expect(await vendor()).toHaveValue("V-0001  Norvale Distribution");
    const chosen = await press("Chosen: vendor V-0001 Norvale Distribution");
    expect(chosen).toHaveFocus();
    expect(chosen).toHaveAttribute("aria-disabled", "true");
    await user.click(await press(SAVE));
    const change = await press("Change who gets paid");
    await waitFor(() => {
      expect(change).toHaveFocus();
    });
    expect(stand.bodies).toEqual([
      {
        issuer: "VENDOR",
        documentVersion: 1,
        vendorNo: "V-0001",
        details: {
          bankAccountNo: { how: "READ" },
          swiftCode: { how: "READ" },
          iban: { how: "NONE" },
        },
      },
    ]);
    expect(screen.getByText("Same bank details")).toBeVisible();
    expect(said()).toBe(
      "Saved: Norvale Distribution gets paid. The bank details given for this document are the ones on record for this vendor.",
    );
  });

  it("finds any other vendor by number or name", async () => {
    const stand = servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.type(await vendor(), "V-0003");
    await user.click(await screen.findByRole("option", { name: /V-0003/ }));
    await user.click(await press(SAVE));
    await press("Change who gets paid");
    expect(stand.bodies[0]).toMatchObject({ vendorNo: "V-0003" });
  });

  it("asks for the vendor when Save is pressed without one, and sends nothing", async () => {
    const stand = servePayee();
    serveVendors();
    const { user } = mountPayee();
    await like();
    await user.click(await press(SAVE));
    expect(
      await screen.findByText("Choose the vendor from the list."),
    ).toBeVisible();
    expect(await vendor()).toHaveAttribute("aria-invalid", "true");
    await waitFor(async () => {
      expect(await vendor()).toHaveFocus();
    });
    expect(stand.bodies).toEqual([]);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("offers nothing, and says nothing of it, on a page that prints no name", async () => {
    servePayee(payeeView({ printedName: null }));
    serveVendors();
    mountPayee();
    await vendor();
    expect(screen.queryByText(/^The page names/)).toBeNull();
  });

  it("puts a vendor that Business Central no longer has at its field, and keeps the rest", async () => {
    const stand = servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await like());
    stand.fail = {
      status: 400,
      code: "VALIDATION_FAILED",
      details: [{ path: "vendorNo", message: "vendor_not_found" }],
    };
    await user.click(await press(SAVE));
    expect(
      await screen.findByText(
        "Business Central has no vendor with this number. Choose one from the list.",
      ),
    ).toBeVisible();
    expect(await vendor()).toHaveAttribute("aria-invalid", "true");
    expect(await vendor()).toHaveValue("V-0001  Norvale Distribution");
  });
});

describe("a bank detail of a vendor's paper", () => {
  it("says where each one is printed, and turns the page to it", async () => {
    servePayee();
    serveVendors();
    const { user, shown } = mountPayee();
    await user.click(await press("Show on page: SWIFT code"));
    expect(shown).toHaveBeenCalledExactlyOnceWith(2, "swiftCode-1");
    expect(screen.getByText("As printed on page 1.")).toBeVisible();
    expect(screen.getByText("As printed on page 2.")).toBeVisible();
    expect(screen.getByText("None was found.")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Show on page: IBAN" }),
    ).toBeNull();
  });

  it("names the file, and has no page to turn to, for a spreadsheet", async () => {
    servePayee();
    serveVendors();
    mountPayee({ sheet: true });
    expect(await screen.findAllByText("As printed in the file.")).toHaveLength(
      2,
    );
    expect(screen.queryByRole("button", { name: /^Show on page/ })).toBeNull();
  });

  it("can be typed instead, with focus in the field, and goes back to the printed one", async () => {
    const stand = servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await typeInstead("account number"));
    const field = await screen.findByRole("textbox", {
      name: /Account number/,
    });
    expect(field).toHaveFocus();
    expect(field).toHaveAccessibleDescription(
      "Another one is printed on page 1. 4 to 34 letters and digits. Spaces, dots and hyphens do not matter.",
    );
    await user.type(field, "000-111-222");
    await user.click(await press("Use what is printed: account number"));
    expect(
      screen.queryByRole("textbox", { name: /Account number/ }),
    ).toBeNull();
    // The button that was pressed is the one that types again.
    expect(await typeInstead("account number")).toHaveFocus();
    // What was typed is gone, not kept behind the button.
    await user.click(await typeInstead("account number"));
    expect(
      await screen.findByRole("textbox", { name: /Account number/ }),
    ).toHaveValue("");
    expect(stand.bodies).toEqual([]);
  });

  it("counts as unsaved once it is switched to typing, and no longer once it is switched back", async () => {
    servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await typeInstead("account number"));
    expect(anyFormDirty()).toBe(true);
    await user.type(
      await screen.findByRole("textbox", { name: /Account number/ }),
      "000",
    );
    await user.click(await press("Use what is printed: account number"));
    expect(anyFormDirty()).toBe(false);
  });

  it("leaves its error line behind when it goes back to what is printed", async () => {
    const stand = servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await like());
    await user.click(await typeInstead("account number"));
    await user.click(await press(SAVE));
    expect(await screen.findByText("Type the account number.")).toBeVisible();
    await user.click(await press("Use what is printed: account number"));
    expect(screen.queryByText("Type the account number.")).toBeNull();
    // Typing starts afresh, with nothing said before anything was typed.
    await user.click(await typeInstead("account number"));
    expect(
      await screen.findByRole("textbox", { name: /Account number/ }),
    ).not.toHaveAttribute("aria-invalid", "true");
    expect(stand.bodies).toEqual([]);
  });

  it("asks for a typed number again when the answer is changed, and says why", async () => {
    const { details, ...view } = decidedVendor();
    servePayee({
      ...view,
      details: details.map((detail) =>
        detail.key === "bankAccountNo"
          ? { ...detail, given: "TYPED" as const }
          : detail,
      ),
    });
    serveVendors();
    const { user } = mountPayee();
    await user.click(await press("Change who gets paid"));
    const box = await screen.findByRole("textbox", { name: /Account number/ });
    expect(box).toHaveValue("");
    expect(box).toHaveAccessibleDescription(
      /What was typed before is sealed, so type it again\.$/,
    );
  });

  it("is a box that the browser neither fills in, nor remembers, nor checks for spelling", async () => {
    servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await typeInstead("account number"));
    const box = await screen.findByRole("textbox", { name: /Account number/ });
    expect(box).toHaveAttribute("autocomplete", "off");
    expect(box).toHaveAttribute("spellcheck", "false");
  });

  it("keeps focus in an empty box while a button is pressed, so no error line moves the button away", async () => {
    servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await typeInstead("account number"));
    const box = await screen.findByRole("textbox", { name: /Account number/ });
    const back = await press("Use what is printed: account number");
    await user.pointer({ keys: "[MouseLeft>]", target: back });
    expect(box).toHaveFocus();
    expect(screen.queryByText("Type the account number.")).toBeNull();
    await user.pointer({ keys: "[/MouseLeft]", target: back });
    expect(box).not.toBeInTheDocument();
    // Left in any other way, an empty box says what is missing.
    await user.click(await typeInstead("account number"));
    await user.tab();
    expect(await screen.findByText("Type the account number.")).toBeVisible();
  });

  it("is sent as typed, and is nowhere on the page or in the library's memory once it was saved", async () => {
    const stand = servePayee();
    serveVendors();
    const { user, client } = mountPayee();
    await user.click(await like());
    await user.click(await press("Type it: IBAN"));
    await user.type(
      await screen.findByRole("textbox", { name: /IBAN/ }),
      "ZZ00 1111 2222 3333",
    );
    await user.click(await press(SAVE));
    await press("Change who gets paid");
    expect(stand.bodies[0]).toMatchObject({
      details: { iban: { how: "TYPED", value: "ZZ00 1111 2222 3333" } },
    });
    expect(document.body.innerHTML).not.toContain("1111");
    await waitFor(() => {
      expect(client.getMutationCache().getAll()).toEqual([]);
    });
    const kept = client
      .getQueryCache()
      .getAll()
      .map((query) => query.state.data);
    expect(JSON.stringify(kept)).not.toContain("1111");
    expect(screen.getByText("typed by a person")).toBeVisible();
  });

  it("is judged before anything is sent, at its own field", async () => {
    const stand = servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await like());
    await user.click(await typeInstead("SWIFT code"));
    await user.click(await press(SAVE));
    expect(await screen.findByText("Type the SWIFT code.")).toBeVisible();
    const field = screen.getByRole("textbox", { name: /SWIFT code/ });
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveFocus();
    await user.type(field, "NOPE");
    expect(
      await screen.findByText(
        "A SWIFT code has 8 or 11 characters: 6 letters, then letters or digits.",
      ),
    ).toBeVisible();
    expect(stand.bodies).toEqual([]);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("must be typed when the page prints two, or when only an AI read it from a picture", async () => {
    servePayee(
      payeeView({
        details: [
          payeeDetail("bankAccountNo", { found: "several" }),
          payeeDetail("swiftCode", { found: "picture" }),
          notPrinted("iban"),
        ],
      }),
    );
    serveVendors();
    mountPayee();
    expect(
      await screen.findByRole("textbox", { name: /Account number/ }),
    ).toHaveAccessibleDescription(
      /^The page can be read more than one way\. Type the one to pay into\./,
    );
    expect(
      screen.getByRole("textbox", { name: /SWIFT code/ }),
    ).toHaveAccessibleDescription(
      /^An AI read one from the picture\. Type what you see\./,
    );
    expect(
      screen.queryByRole("button", { name: /^Use what is printed/ }),
    ).toBeNull();
    // No focus is taken by a field that was there from the start.
    expect(document.body).toHaveFocus();
  });

  it("is typed, or said not to be there, when the page only may print one", async () => {
    const stand = servePayee(
      payeeView({
        details: [
          payeeDetail("bankAccountNo"),
          payeeDetail("swiftCode"),
          unclear("iban"),
        ],
      }),
    );
    serveVendors();
    const { user, shown } = mountPayee();
    await user.click(await like());
    expect(
      screen.getByRole("textbox", { name: /IBAN/ }),
    ).toHaveAccessibleDescription(
      /^Something on page 1 may be one\. Type what you see, or say that there is none\./,
    );
    await user.click(await press("Show on page: IBAN"));
    expect(shown).toHaveBeenCalledExactlyOnceWith(1, "iban-1");
    // Nothing is taken for granted: a save without an answer asks for one.
    await user.click(await press(SAVE));
    expect(await screen.findByText("Type the IBAN.")).toBeVisible();
    expect(stand.bodies).toEqual([]);
    await user.click(await press("There is none: IBAN"));
    expect(
      screen.getByText("Left out. Something on page 1 may be one."),
    ).toBeVisible();
    expect(await press("Type it: IBAN")).toBeVisible();
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(await press(SAVE));
    await press("Change who gets paid");
    expect(stand.bodies).toMatchObject([
      { details: { bankAccountNo: { how: "READ" }, iban: { how: "NONE" } } },
    ]);
  });

  it("asks a person to say so when the page prints no account at all", async () => {
    const stand = servePayee(
      payeeView({
        details: [
          notPrinted("bankAccountNo"),
          notPrinted("swiftCode"),
          notPrinted("iban"),
        ],
      }),
    );
    stand.check = { outcome: "no-details", differingFields: [] };
    serveVendors();
    const { user } = mountPayee();
    await user.click(await like());
    expect(
      screen.getByRole("textbox", { name: /Account number/ }),
    ).toHaveAccessibleDescription(
      /^None was found\. Type what you see, or say that there is none\./,
    );
    await user.click(await press(SAVE));
    expect(await screen.findByText("Type the account number.")).toBeVisible();
    expect(stand.bodies).toEqual([]);
    await user.click(await press("There is none: account number"));
    await user.click(await press(SAVE));
    expect(await screen.findByText("No bank details")).toBeVisible();
    expect(stand.bodies).toMatchObject([
      { details: { bankAccountNo: { how: "NONE" }, iban: { how: "NONE" } } },
    ]);
  });

  it("puts the server's refusal at the field it is about, and keeps what was typed until the printed one is taken", async () => {
    const stand = servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await like());
    await user.click(await typeInstead("account number"));
    await user.type(
      await screen.findByRole("textbox", { name: /Account number/ }),
      "000-111-222",
    );
    stand.fail = {
      status: 400,
      code: "VALIDATION_FAILED",
      details: [{ path: "details.bankAccountNo", message: "bad_format" }],
    };
    await user.click(await press(SAVE));
    const refused = await screen.findByText(
      "An account number has 4 to 34 letters and digits, and at least 4 digits.",
    );
    expect(refused).toBeVisible();
    const field = screen.getByRole("textbox", { name: /Account number/ });
    expect(field).toHaveValue("000-111-222");
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    await user.click(await press("Use what is printed: account number"));
    expect(refused).not.toBeInTheDocument();
  });
});

describe("a save that does not go through", () => {
  it("says that the document was changed elsewhere, keeps the form, and the next save sends the new version", async () => {
    const stand = servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await like());
    stand.payee = { ...stand.payee, documentVersion: 4 };
    await user.click(await press(SAVE));
    const form = await screen.findByRole("form", {
      name: "The vendor that gets paid",
    });
    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "This document was changed elsewhere. Here is its current state.",
    );
    expect(await vendor()).toHaveValue("V-0001  Norvale Distribution");
    await user.click(await press(SAVE));
    await press("Change who gets paid");
    expect(stand.bodies.map((body) => body.documentVersion)).toEqual([1, 4]);
  });

  it("says why once somebody else's answer took the form away, and takes focus to what stands now", async () => {
    const stand = servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await like());
    stand.payee = decidedVendor({ documentVersion: 4 });
    await user.click(await press(SAVE));
    expect(await press("Change who gets paid")).toBeVisible();
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getAllByRole("alert").map((one) => one.textContent)).toEqual([
      "This document was changed elsewhere. Here is its current state.",
    ]);
    await waitFor(() => {
      expect(document.getElementById("document-payee-card")).toHaveFocus();
    });
    // Nothing of it is left once the person goes on.
    await user.click(await press("Change who gets paid"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says a refusal once, in the form, for as long as the form is there", async () => {
    const stand = servePayee(decidedVendor());
    serveVendors();
    const { user } = mountPayee();
    await user.click(await press("Change who gets paid"));
    stand.payee = { ...stand.payee, documentVersion: 4 };
    await user.click(await press(SAVE));
    const form = await screen.findByRole("form", {
      name: "The vendor that gets paid",
    });
    const alert = await within(form).findByRole("alert");
    expect(screen.getAllByRole("alert")).toEqual([alert]);
    await user.click(await press("Cancel"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says a fault in the app's words with its trace id", async () => {
    const stand = servePayee();
    serveVendors();
    const { user } = mountPayee();
    await user.click(await like());
    stand.fail = { status: 500, code: "INTERNAL_ERROR" };
    await user.click(await press(SAVE));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("trace-payee-1");
    expect(alert).not.toHaveTextContent("server words");
    expect(await vendor()).toHaveValue("V-0001  Norvale Distribution");
  });

  it("asks before the page is left with a vendor picked and not saved, and not once it is saved", async () => {
    servePayee();
    serveVendors();
    const { user, router } = mountPayee();
    await like();
    expect(anyFormDirty()).toBe(false);
    await user.click(await like());
    expect(anyFormDirty()).toBe(true);
    act(() => {
      void router.navigate("/elsewhere");
    });
    const dialog = await screen.findByRole("dialog", {
      name: "Leave without saving?",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Keep editing" }),
    );
    expect(await vendor()).toHaveValue("V-0001  Norvale Distribution");
    await user.click(await press(SAVE));
    await press("Change who gets paid");
    expect(anyFormDirty()).toBe(false);
    act(() => {
      void router.navigate("/elsewhere");
    });
    expect(await screen.findByText(ELSEWHERE)).toBeVisible();
  });
});
