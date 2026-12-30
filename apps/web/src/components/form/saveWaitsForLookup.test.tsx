import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { z } from "zod";
import { FormShell } from "./FormShell";
import { LookupField } from "./LookupField";
import { LOOKUP_WAIT_LIMIT_MS } from "./pendingLookups";
import { lookupValueSchema, requiredLookup } from "./lookup";
import { useFormSave } from "./useFormSave";
import { useZodForm } from "./useZodForm";
import { KitForm, LABELS, renderInRouter, signInAs, VALID } from "./kitHarness";
import type { LookupOption, LookupSearch } from "./lookup";

beforeAll(async () => {
  await i18n.loadNamespaces("form");
});

beforeEach(() => {
  localStorage.clear();
  signInAs("SUPPORT");
});

const DUNEFALL: LookupOption = {
  number: "C-0010",
  name: "Dunefall General Trading LLC",
};
const NOT_CHOSEN = "Choose a customer from the list.";
const VENDOR: LookupOption = { number: "V-0001", name: "Zed Supplies" };

interface HeldCall {
  query: string;
  signal: AbortSignal;
  answer: (options: readonly LookupOption[]) => void;
}

/** A search whose answers the test hands out, one call at a time. */
function controlledSearch() {
  const calls: HeldCall[] = [];
  const search: LookupSearch = (query, signal) =>
    new Promise((resolve) => {
      calls.push({ query, signal, answer: resolve });
    });
  /** The search still wanted for this text: the one an answer is applied to. */
  const live = (query: string) =>
    calls.find((call) => call.query === query && !call.signal.aborted);
  return { search, calls, live };
}

const pause = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

/**
 * A form with a remark typed, so that Save may run, and the customer typed but
 * not chosen, its search still out. Nothing is committed yet.
 */
async function typedCustomer(text: string) {
  const user = userEvent.setup();
  const onSave = vi.fn(() => Promise.resolve());
  const held = controlledSearch();
  renderInRouter(
    <KitForm
      search={held.search}
      onSave={onSave}
      defaults={{ ...VALID, customer: null }}
    />,
  );
  await user.type(
    await screen.findByRole("textbox", { name: LABELS.remarks }),
    "A",
  );
  const box = screen.getByRole("combobox", { name: LABELS.customer });
  await user.type(box, text);
  await waitFor(() => {
    expect(held.live(text)).toBeDefined();
  });
  return { user, onSave, box, ...held };
}

const saveButton = () => screen.getByRole("button", { name: /^Sav/ });

const answer = (call: HeldCall | undefined, options: readonly LookupOption[]) =>
  act(async () => {
    call?.answer(options);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

const DUNEFALL_SENT = [
  expect.objectContaining({
    customer: { number: "C-0010", name: "Dunefall General Trading LLC" },
  }),
];

describe("a save pressed while a lookup is still answering", () => {
  it("after Enter on typed text: waits, then sends once with the record picked", async () => {
    const { user, onSave, live } = await typedCustomer("dune");
    await user.keyboard("{Enter}");
    await user.click(saveButton());
    await pause(20);
    expect(onSave).not.toHaveBeenCalled();
    expect(saveButton()).toHaveAttribute("aria-busy", "true");
    expect(saveButton()).toHaveAttribute("aria-disabled", "true");

    await answer(live("dune"), [DUNEFALL]);
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(onSave.mock.calls[0]).toEqual(DUNEFALL_SENT);
    await waitFor(() => {
      expect(saveButton()).not.toHaveAttribute("aria-busy");
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    // The sent values, record included, are the form's clean state: a snapshot
    // taken before the wait would leave the form dirty.
    expect(saveButton()).toHaveAttribute("aria-disabled", "true");
    expect(saveButton()).toHaveAccessibleDescription("No changes to save.");
  });

  it("after leaving the field with the mouse and no Enter: the same", async () => {
    const { user, onSave, live } = await typedCustomer("dune");
    await user.click(saveButton());
    expect(onSave).not.toHaveBeenCalled();

    await answer(live("dune"), [DUNEFALL]);
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(onSave.mock.calls[0]).toEqual(DUNEFALL_SENT);
  });

  it("by Ctrl+S, with the lookup list still open: the same", async () => {
    const { user, onSave, live } = await typedCustomer("dune");
    await user.keyboard("{Control>}s{/Control}");
    expect(onSave).not.toHaveBeenCalled();

    await answer(live("dune"), [DUNEFALL]);
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(onSave.mock.calls[0]).toEqual(DUNEFALL_SENT);
  });

  it("when the text names nothing: nothing is sent, the error stays on the field, and focus is there", async () => {
    const { user, onSave, box, live } = await typedCustomer("zzz");
    await user.keyboard("{Enter}");
    await user.click(saveButton());
    expect(onSave).not.toHaveBeenCalled();

    await answer(live("zzz"), []);
    expect(await screen.findByText(NOT_CHOSEN)).toBeVisible();
    await pause(60);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText(NOT_CHOSEN)).toBeVisible();
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(box).toHaveFocus();
    expect(saveButton()).not.toHaveAttribute("aria-busy");
  });

  it("two presses while it waits make one save", async () => {
    const { user, onSave, live } = await typedCustomer("dune");
    await user.keyboard("{Enter}");
    await user.click(saveButton());
    // The button says it is saving, so a second press does nothing; the
    // shortcut is the other way in, and it is held off the same way.
    await user.click(saveButton());
    await user.keyboard("{Control>}s{/Control}");
    await answer(live("dune"), [DUNEFALL]);
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    await pause(60);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("a person who types in the lookup again ends the wait: the save then runs on what is there and focus goes to the field", async () => {
    const { user, onSave, box } = await typedCustomer("dune");
    await user.keyboard("{Enter}");
    await user.click(saveButton());
    expect(onSave).not.toHaveBeenCalled();
    // Held, not run: the button says it is saving.
    expect(saveButton()).toHaveAttribute("aria-busy", "true");

    // Not user.type: that clicks the box first and would put focus there
    // whether or not the save ran. Focus is on Save until a save fails.
    act(() => {
      fireEvent.change(box, { target: { value: "dunex" } });
    });
    expect(saveButton()).toHaveFocus();
    // Well inside the limit: typing ended the wait, not the clock.
    await waitFor(
      () => {
        expect(saveButton()).not.toHaveAttribute("aria-busy");
      },
      { timeout: 1500 },
    );
    expect(onSave).not.toHaveBeenCalled();
    // Only a save that ran and failed validation moves focus off the button.
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute("aria-invalid", "true");
  });

  it("at the limit, a lookup that never answers stops holding the save, and the error shows", async () => {
    const { user, onSave } = await typedCustomer("dune");
    await user.keyboard("{Enter}");
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      await act(async () => {
        saveButton().click();
        await vi.advanceTimersByTimeAsync(LOOKUP_WAIT_LIMIT_MS - 100);
      });
      expect(onSave).not.toHaveBeenCalled();
      expect(saveButton()).toHaveAttribute("aria-busy", "true");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(saveButton()).not.toHaveAttribute("aria-busy");
    } finally {
      vi.useRealTimers();
    }
    expect(onSave).not.toHaveBeenCalled();
    expect(await screen.findByText(NOT_CHOSEN)).toBeVisible();
  });
});

/** Runs `run` on fake timers, which are always put back. */
async function onFakeTimers(run: () => Promise<void>) {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  try {
    await run();
  } finally {
    vi.useRealTimers();
  }
}

const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

describe("a search that answers after the limit", () => {
  it("fills the list but picks nothing: the field keeps its text, the error stays and nothing is sent", async () => {
    const { user, onSave, box, live } = await typedCustomer("dune");
    await user.keyboard("{Enter}");
    await onFakeTimers(async () => {
      await act(async () => {
        saveButton().click();
        await vi.advanceTimersByTimeAsync(LOOKUP_WAIT_LIMIT_MS + 100);
      });
      expect(onSave).not.toHaveBeenCalled();
      expect(screen.getByText(NOT_CHOSEN)).toBeVisible();
      expect(box).toHaveFocus();

      await act(async () => {
        live("dune")?.answer([DUNEFALL]);
        await vi.advanceTimersByTimeAsync(100);
      });
      expect(box).toHaveValue("dune");
      expect(screen.getByText(NOT_CHOSEN)).toBeVisible();
      expect(box).toHaveAttribute("aria-invalid", "true");
      expect(onSave).not.toHaveBeenCalled();
    });
  });

  it("leaves the person able to choose: the row picks, the error goes, and a second Save sends once", async () => {
    const { user, onSave, box, live } = await typedCustomer("dune");
    await user.keyboard("{Enter}");
    await onFakeTimers(async () => {
      await act(async () => {
        saveButton().click();
        await vi.advanceTimersByTimeAsync(LOOKUP_WAIT_LIMIT_MS + 100);
      });
      await act(async () => {
        live("dune")?.answer([DUNEFALL]);
        await vi.advanceTimersByTimeAsync(100);
      });
      expect(
        screen.getByRole("option", { name: /Dunefall General Trading/ }),
      ).toBeVisible();

      act(() => {
        fireEvent.keyDown(box, { key: "ArrowDown" });
      });
      act(() => {
        fireEvent.keyDown(box, { key: "Enter" });
      });
      await advance(50);
      expect(box).toHaveValue("C-0010  Dunefall General Trading LLC");
      expect(screen.queryByText(NOT_CHOSEN)).toBeNull();
      expect(onSave).not.toHaveBeenCalled();

      await act(async () => {
        saveButton().click();
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave.mock.calls[0]).toEqual(DUNEFALL_SENT);
    });
  });
});

const twoSchema = z.object({
  customer: requiredLookup("Choose a customer."),
  vendor: requiredLookup("Choose a vendor."),
});
type TwoInput = z.input<typeof twoSchema>;

function TwoLookups({
  customers,
  vendors,
  onSave,
}: {
  customers: LookupSearch;
  vendors: LookupSearch;
  onSave: (values: TwoInput) => Promise<unknown>;
}) {
  const form = useZodForm<TwoInput>({
    schema: twoSchema,
    defaultValues: { customer: null, vendor: null },
  });
  const save = useFormSave(form, { onSave });
  return (
    <FormShell form={form} aria-label="Two lookups">
      <LookupField
        control={form.control}
        name="customer"
        label="Customer"
        search={customers}
        debounceMs={0}
      />
      <LookupField
        control={form.control}
        name="vendor"
        label="Vendor"
        search={vendors}
        debounceMs={0}
      />
      <button type="button" onClick={() => void save()}>
        Save both
      </button>
    </FormShell>
  );
}

describe("two lookups resolving, one of which never answers", () => {
  it("at the limit the save runs: the answered field holds its record and the other is flagged", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    const customers = controlledSearch();
    const vendors = controlledSearch();
    renderInRouter(
      <TwoLookups
        customers={customers.search}
        vendors={vendors.search}
        onSave={onSave}
      />,
    );
    const customer = await screen.findByRole("combobox", { name: "Customer" });
    const vendor = screen.getByRole("combobox", { name: "Vendor" });
    await user.type(customer, "dune");
    await waitFor(() => {
      expect(customers.live("dune")).toBeDefined();
    });
    await user.keyboard("{Enter}");
    await user.type(vendor, "zed");
    await waitFor(() => {
      expect(vendors.live("zed")).toBeDefined();
    });
    await user.keyboard("{Enter}");
    await onFakeTimers(async () => {
      await act(async () => {
        screen.getByRole("button", { name: "Save both" }).click();
        await vi.advanceTimersByTimeAsync(1000);
      });
      await act(async () => {
        customers.live("dune")?.answer([DUNEFALL]);
        await vi.advanceTimersByTimeAsync(100);
      });
      // The customer's answer is not enough: the vendor's lookup still holds it.
      expect(onSave).not.toHaveBeenCalled();
      // A save that ran at the press would have flagged the vendor by now.
      expect(vendor).not.toHaveAttribute("aria-invalid", "true");
      await advance(LOOKUP_WAIT_LIMIT_MS + 100);
      expect(onSave).not.toHaveBeenCalled();
      expect(customer).toHaveValue("C-0010  Dunefall General Trading LLC");
      expect(customer).not.toHaveAttribute("aria-invalid", "true");
      expect(vendor).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByText("Choose a vendor.")).toBeVisible();
      expect(screen.queryByText("Choose a customer.")).toBeNull();

      // Given up on, the vendor's late answer fills its list and picks nothing.
      await act(async () => {
        vendors.live("zed")?.answer([VENDOR]);
        await vi.advanceTimersByTimeAsync(100);
      });
      expect(vendor).toHaveValue("zed");
      expect(vendor).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByText("Choose a vendor.")).toBeVisible();
      expect(customer).toHaveValue("C-0010  Dunefall General Trading LLC");
      expect(onSave).not.toHaveBeenCalled();
    });
  });
});

const optionalSchema = z.object({ customer: lookupValueSchema.nullable() });
type OptionalInput = z.input<typeof optionalSchema>;

function OptionalLookup({
  search,
  onSave,
}: {
  search: LookupSearch;
  onSave: (values: OptionalInput) => Promise<unknown>;
}) {
  const form = useZodForm<OptionalInput>({
    schema: optionalSchema,
    defaultValues: { customer: null },
  });
  const save = useFormSave(form, { onSave });
  return (
    <FormShell form={form} aria-label="Optional lookup">
      <LookupField
        control={form.control}
        name="customer"
        label="Customer"
        search={search}
        debounceMs={0}
      />
      <button type="button" onClick={() => void save()}>
        Save it
      </button>
    </FormShell>
  );
}

describe("a lookup that the form lets stay empty", () => {
  it("given up on at the limit, it flags its own text, and its late answer picks nothing", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    const held = controlledSearch();
    renderInRouter(<OptionalLookup search={held.search} onSave={onSave} />);
    const box = await screen.findByRole("combobox", { name: "Customer" });
    await user.type(box, "dune");
    await waitFor(() => {
      expect(held.live("dune")).toBeDefined();
    });
    await user.keyboard("{Enter}");
    await onFakeTimers(async () => {
      await act(async () => {
        screen.getByRole("button", { name: "Save it" }).click();
        await vi.advanceTimersByTimeAsync(LOOKUP_WAIT_LIMIT_MS + 100);
      });
      // Validation accepts an empty field, but the give-up says the typed text
      // names nothing, and a save does not go past that (#463).
      expect(onSave).not.toHaveBeenCalled();
      expect(box).toHaveFocus();
      expect(box).toHaveAttribute("aria-invalid", "true");
      expect(
        screen.getByText("Choose one of the records in the list."),
      ).toBeVisible();

      await act(async () => {
        held.live("dune")?.answer([DUNEFALL]);
        await vi.advanceTimersByTimeAsync(100);
      });
      expect(box).toHaveValue("dune");
      expect(box).toHaveAttribute("aria-invalid", "true");
      expect(
        screen.getByText("Choose one of the records in the list."),
      ).toBeVisible();
      expect(onSave).not.toHaveBeenCalled();
    });
  });
});

const removableSchema = z.object({ vendor: lookupValueSchema.nullable() });
type RemovableInput = z.input<typeof removableSchema>;

/** A lookup that a person can take off the page, as a line is taken out of a grid. */
function RemovableLookup({
  vendors,
  onSave,
}: {
  vendors: LookupSearch;
  onSave: (values: RemovableInput) => Promise<unknown>;
}) {
  const form = useZodForm<RemovableInput>({
    schema: removableSchema,
    defaultValues: { vendor: null },
  });
  const save = useFormSave(form, { onSave });
  const [shown, setShown] = useState(true);
  return (
    <FormShell form={form} aria-label="Removable lookup">
      {shown ? (
        <LookupField
          control={form.control}
          name="vendor"
          label="Vendor"
          search={vendors}
          debounceMs={0}
        />
      ) : null}
      <button
        type="button"
        onClick={() => {
          setShown(false);
        }}
      >
        Take the vendor away
      </button>
      <button type="button" onClick={() => void save()}>
        Save it
      </button>
    </FormShell>
  );
}

describe("a lookup that leaves the page while it is resolving", () => {
  it("no longer holds a save: one pressed after it went runs at once", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    const vendors = controlledSearch();
    renderInRouter(
      <RemovableLookup vendors={vendors.search} onSave={onSave} />,
    );
    const vendor = await screen.findByRole("combobox", { name: "Vendor" });
    await user.type(vendor, "zed");
    await waitFor(() => {
      expect(vendors.live("zed")).toBeDefined();
    });
    await user.keyboard("{Enter}");
    await user.click(
      screen.getByRole("button", { name: "Take the vendor away" }),
    );
    expect(screen.queryByRole("combobox", { name: "Vendor" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save it" }));
    // A wait left behind by the field would hold this save for the whole limit.
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });
});

// That a save with no lookup resolving starts in the same tick is held by the
// older suites (saveFlow, DocumentForm, DocumentActions): a waitFor cannot see
// one added microtask.
describe("a form with no lookup answering", () => {
  it("a form with no lookup resolving saves, and sends once", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderInRouter(<KitForm defaults={VALID} onSave={onSave} />);
    await user.type(
      await screen.findByRole("textbox", { name: LABELS.remarks }),
      "A",
    );
    act(() => {
      saveButton().click();
    });
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });
});

const nameSchema = z.object({ name: z.string() });
type NameInput = z.input<typeof nameSchema>;

function SavedThenFails({ onCaught }: { onCaught?: (error: unknown) => void }) {
  const form = useZodForm<NameInput>({
    schema: nameSchema,
    defaultValues: { name: "a" },
  });
  const save = useFormSave(form, {
    onSave: () => Promise.resolve(),
    onSaved: () => {
      throw new Error("after save failed");
    },
  });
  return (
    <FormShell form={form} aria-label="Fails after save">
      <button
        type="button"
        onClick={() => {
          if (onCaught) save().catch(onCaught);
          else void save();
        }}
      >
        Save it
      </button>
    </FormShell>
  );
}

/** What Node reports as unhandled while `run` goes, in place of the test runner's own listeners. */
async function unhandledDuring(run: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const record = (reason: unknown) => {
    seen.push(reason);
  };
  const others = process.listeners("unhandledRejection");
  process.removeAllListeners("unhandledRejection");
  process.on("unhandledRejection", record);
  try {
    await run();
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    process.off("unhandledRejection", record);
    others.forEach((listener) => process.on("unhandledRejection", listener));
  }
  return seen;
}

describe("a save whose onSaved throws, with no lookup resolving", () => {
  it("reaches a caller that does not catch it, as an unhandled rejection", async () => {
    const user = userEvent.setup();
    renderInRouter(<SavedThenFails />);
    const seen = await unhandledDuring(async () => {
      await user.click(await screen.findByRole("button", { name: "Save it" }));
    });
    expect(seen).toEqual([new Error("after save failed")]);
  });

  it("is caught once by a caller that catches it, and reports nothing else", async () => {
    const user = userEvent.setup();
    const onCaught = vi.fn();
    renderInRouter(<SavedThenFails onCaught={onCaught} />);
    const seen = await unhandledDuring(async () => {
      await user.click(await screen.findByRole("button", { name: "Save it" }));
    });
    expect(seen).toEqual([]);
    expect(onCaught).toHaveBeenCalledTimes(1);
  });
});

const pairSchema = z.object({ customer: requiredLookup("Choose one.") });
type PairInput = z.input<typeof pairSchema>;

// Both presses come inside one event, before React has rendered: only a ref
// can tell the second that the first is already waiting.
function PressedTwice({
  search,
  onSave,
}: {
  search: LookupSearch;
  onSave: (values: PairInput) => Promise<unknown>;
}) {
  const form = useZodForm<PairInput>({
    schema: pairSchema,
    defaultValues: { customer: null },
  });
  const save = useFormSave(form, { onSave });
  return (
    <FormShell form={form} aria-label="Pair">
      <LookupField
        control={form.control}
        name="customer"
        label="Customer"
        search={search}
        debounceMs={0}
      />
      <button
        type="button"
        onClick={() => {
          void save();
          void save();
        }}
      >
        Press twice
      </button>
    </FormShell>
  );
}

describe("two presses before a render", () => {
  it("make one save, even when both come inside one event", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    const held = controlledSearch();
    renderInRouter(<PressedTwice search={held.search} onSave={onSave} />);
    await user.type(
      await screen.findByRole("combobox", { name: "Customer" }),
      "dune",
    );
    await waitFor(() => {
      expect(held.live("dune")).toBeDefined();
    });
    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("button", { name: "Press twice" }));
    await answer(held.live("dune"), [DUNEFALL]);
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    await pause(60);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("also with no lookup resolving: one press, one save", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    const held = controlledSearch();
    renderInRouter(<PressedTwice search={held.search} onSave={onSave} />);
    const box = await screen.findByRole("combobox", { name: "Customer" });
    await user.type(box, "dune");
    await waitFor(() => {
      expect(held.live("dune")).toBeDefined();
    });
    await answer(held.live("dune"), [DUNEFALL]);
    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("button", { name: "Press twice" }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    await pause(60);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
