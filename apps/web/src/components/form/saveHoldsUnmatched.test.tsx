import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import i18n from "@/i18n";
import { FormActions } from "./FormActions";
import { FormShell } from "./FormShell";
import { LookupField } from "./LookupField";
import { lookupValueSchema } from "./lookup";
import { SaveButton } from "./SaveButton";
import { TextField } from "./TextField";
import { useFormSave } from "./useFormSave";
import { useZodForm } from "./useZodForm";
import { KIT_CUSTOMERS, renderInRouter, signInAs } from "./kitHarness";
import type { LookupSearch } from "./lookup";

beforeAll(async () => {
  await i18n.loadNamespaces("form");
});

beforeEach(() => {
  localStorage.clear();
  signInAs("SUPPORT");
});

// The lookup is optional: the schema is happy with null, so only the kit can
// know that typed text named no record.
const schema = z.object({
  remark: z.string(),
  partner: lookupValueSchema.nullable(),
});
type Input = z.input<typeof schema>;

const search: LookupSearch = (query) =>
  Promise.resolve(
    KIT_CUSTOMERS.filter((c) =>
      `${c.number} ${c.name}`.toLowerCase().includes(query.toLowerCase()),
    ),
  );

function OptionalLookupForm({
  onSave,
  defaults,
}: {
  onSave: (values: Input) => Promise<unknown>;
  defaults?: Partial<Input>;
}) {
  const form = useZodForm<Input>({
    schema,
    defaultValues: { remark: "", partner: null, ...defaults },
  });
  const save = useFormSave(form, { onSave });
  return (
    <FormShell form={form} aria-label="Optional lookup form">
      <TextField control={form.control} name="remark" label="Remark" />
      <LookupField
        control={form.control}
        name="partner"
        label="Partner"
        search={search}
        debounceMs={0}
      />
      <FormActions>
        <SaveButton form={form} onSave={save} />
      </FormActions>
    </FormShell>
  );
}

const save = () => screen.getByRole("button", { name: /^Save$/ });

async function typeRemark(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByRole("textbox", { name: "Remark" }), "A");
}

describe("an optional lookup holding text that names no record", () => {
  it("holds the save back: nothing is sent, the field says why and has focus", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderInRouter(<OptionalLookupForm onSave={onSave} />);
    await typeRemark(user);
    const box = screen.getByRole("combobox", { name: "Partner" });
    await user.type(box, "zzz{Enter}");
    await screen.findByText("Choose one of the records in the list.");

    await user.click(save());
    await waitFor(() => {
      expect(box).toHaveFocus();
    });
    expect(onSave).not.toHaveBeenCalled();
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(
      screen.getByText("Choose one of the records in the list."),
    ).toBeVisible();
  });

  it("holds it when the field was only left, with no Enter", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderInRouter(<OptionalLookupForm onSave={onSave} />);
    await typeRemark(user);
    const box = screen.getByRole("combobox", { name: "Partner" });
    await user.type(box, "zzz");
    await user.click(save());
    await waitFor(() => {
      expect(box).toHaveFocus();
    });
    expect(onSave).not.toHaveBeenCalled();
  });

  it("lets the save through once the text is cleared", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderInRouter(<OptionalLookupForm onSave={onSave} />);
    await typeRemark(user);
    const box = screen.getByRole("combobox", { name: "Partner" });
    await user.type(box, "zzz{Enter}");
    await screen.findByText("Choose one of the records in the list.");
    await user.clear(box);
    await user.click(save());
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ partner: null }),
    );
  });

  it("saves as before when the lookup holds a record, or nothing", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.resolve());
    renderInRouter(<OptionalLookupForm onSave={onSave} />);
    await typeRemark(user);
    await user.click(save());
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });

    await user.type(screen.getByRole("textbox", { name: "Remark" }), "B");
    await user.type(
      screen.getByRole("combobox", { name: "Partner" }),
      "C-0010{Enter}",
    );
    await user.click(save());
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(2);
    });
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({
        partner: { number: "C-0010", name: "Dunefall General Trading LLC" },
      }),
    );
  });
});
