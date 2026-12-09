import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  LookupField,
  requiredLookup,
  TextField,
  useZodForm,
  type LookupOption,
  type LookupSearch,
} from "@/components/form";
import { renderInRouter, signInAs } from "@/components/form/kitHarness";
import i18n from "@/i18n";
import { DocumentForm } from "./DocumentForm";
import { EMPTY_TABS, renderDocument } from "./documentHarness";
import type { DocumentAction } from "./types";

beforeAll(async () => {
  await i18n.loadNamespaces(["form", "document-form"]);
});

beforeEach(() => {
  localStorage.clear();
  signInAs("SUPPORT");
});

const saveButton = () => screen.getByRole("button", { name: "Save" });

describe("the Save button of the action bar keeps its element", () => {
  it("is the same node before and after the form becomes dirty", async () => {
    const user = userEvent.setup();
    renderDocument();
    const before = saveButton();
    expect(before).toHaveAttribute("aria-disabled", "true");
    await user.type(
      await screen.findByRole("textbox", { name: "Remarks" }),
      "A",
    );
    expect(saveButton()).not.toHaveAttribute("aria-disabled");
    expect(saveButton()).toBe(before);
  });

  it("is the same node before a save, while it runs and after it ends", async () => {
    const user = userEvent.setup();
    let finish: () => void = () => undefined;
    const onSave = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    renderDocument({ onSave });
    const before = saveButton();
    await user.type(
      await screen.findByRole("textbox", { name: "Remarks" }),
      "A",
    );
    await user.click(saveButton());
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(saveButton()).toHaveAttribute("aria-disabled", "true");
    expect(saveButton()).toBe(before);
    await act(async () => {
      finish();
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    expect(saveButton()).toBe(before);
  });

  it("still says why it is blocked, to a screen reader and as a tooltip", async () => {
    const user = userEvent.setup();
    renderDocument();
    const button = saveButton();
    expect(button).toHaveAccessibleDescription("No changes to save.");
    await user.hover(button);
    expect(await screen.findAllByText("No changes to save.")).not.toHaveLength(
      0,
    );
  });
});

const lookupSchema = z.object({
  remarks: z.string(),
  customer: requiredLookup("Choose a customer from the list."),
});
type LookupInput = z.input<typeof lookupSchema>;

const SAVE: DocumentAction[] = [
  { id: "save", kind: "save", permission: "orders.read" },
];
const OPTION: LookupOption = {
  number: "C-0010",
  name: "Dunefall General Trading",
};
const WORDS = { remarks: "Remarks", customer: "Customer" };

function LookupDocument({
  search,
  onSave,
}: {
  search: LookupSearch;
  onSave: (values: LookupInput) => Promise<unknown>;
}) {
  const form = useZodForm<LookupInput>({
    schema: lookupSchema,
    defaultValues: { remarks: "", customer: null },
  });
  return (
    <DocumentForm
      formId="lookup-harness"
      form={form}
      title="Sales order SO-1"
      number="SO-1"
      formLabel="Sales order"
      header={
        <>
          <TextField
            control={form.control}
            name="remarks"
            label={WORDS.remarks}
          />
          <LookupField
            control={form.control}
            name="customer"
            label={WORDS.customer}
            search={search}
            debounceMs={0}
            required
          />
        </>
      }
      status={{ family: "waiting", label: "Waiting for approval" }}
      actions={SAVE}
      draftKey="test.lookup-document"
      draftOptions={{ debounceMs: 0 }}
      onSave={onSave}
      tabs={EMPTY_TABS}
    />
  );
}

describe("the bar while a save waits for a lookup", () => {
  it("says what it says during a save: the same button, saving, and why", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    let answer: (options: readonly LookupOption[]) => void = () => undefined;
    const search: LookupSearch = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    renderInRouter(
      <QueryClientProvider client={new QueryClient()}>
        <LookupDocument search={search} onSave={onSave} />
      </QueryClientProvider>,
    );
    const before = saveButton();
    await user.type(
      await screen.findByRole("textbox", { name: WORDS.remarks }),
      "A",
    );
    await user.type(
      screen.getByRole("combobox", { name: WORDS.customer }),
      "dune",
    );
    await user.keyboard("{Enter}");
    await user.click(saveButton());

    expect(onSave).not.toHaveBeenCalled();
    expect(saveButton()).toBe(before);
    expect(saveButton()).toHaveAttribute("aria-disabled", "true");
    expect(saveButton()).toHaveAccessibleDescription("Saving.");

    await act(async () => {
      answer([OPTION]);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(onSave.mock.calls[0]).toEqual([
      expect.objectContaining({
        customer: { number: "C-0010", name: "Dunefall General Trading" },
      }),
      false,
    ]);
    expect(saveButton()).toBe(before);
  });
});
