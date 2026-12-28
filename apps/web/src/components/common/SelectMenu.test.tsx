import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { rowsOf } from "@/test/choose";
import { SelectMenu } from "./SelectMenu";

const BRANDS = [
  { value: "", label: "All brands" },
  { value: "ACME", label: "Acme" },
  { value: "BOLT", label: "Bolt" },
  { value: "BRIO", label: "Brio" },
];

const asked = vi.fn();

/** The field over a value of its own, as a page holds it. */
function Held({
  start = "",
  ...rest
}: { start?: string } & Partial<ComponentProps<typeof SelectMenu>>) {
  const [value, setValue] = useState(start);
  return (
    <>
      <label htmlFor="brand">Brand</label>
      <SelectMenu
        id="brand"
        options={BRANDS}
        value={value}
        onChange={(next) => {
          asked(next);
          setValue(next);
        }}
        {...rest}
      />
    </>
  );
}

const field = () => screen.getByRole("combobox", { name: "Brand" });

beforeEach(() => {
  asked.mockClear();
});

describe("a choice from a few", () => {
  it("lists its options and takes the one that is pressed, and the keyboard is back on the field", async () => {
    const user = userEvent.setup();
    render(<Held />);
    expect(await rowsOf(user, field())).toEqual([
      "All brands",
      "Acme",
      "Bolt",
      "Brio",
    ]);
    await user.click(screen.getByRole("option", { name: "Bolt" }));
    expect(asked.mock.calls).toEqual([["BOLT"]]);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field()).toHaveTextContent(/^Bolt$/);
    expect(field()).toHaveFocus();
  });

  it("has an entry with an empty value that is a choice like any other", async () => {
    const user = userEvent.setup();
    render(<Held start="ACME" />);
    await user.click(field());
    await user.click(screen.getByRole("option", { name: "All brands" }));
    expect(asked.mock.calls).toEqual([[""]]);
    expect(field()).toHaveTextContent(/^All brands$/);
    // Radix marks a field whose words are a placeholder, and draws them muted.
    expect(field()).not.toHaveAttribute("data-placeholder");
    await user.click(field());
    expect(screen.getByRole("option", { name: "All brands" })).toHaveAttribute(
      "data-state",
      "checked",
    );
  });

  it("says its placeholder while the value is none of the options", async () => {
    const user = userEvent.setup();
    render(
      <Held start="GONE" options={BRANDS.slice(1)} placeholder="Choose one" />,
    );
    expect(field()).toHaveTextContent(/^Choose one$/);
    expect(field()).toHaveAttribute("data-placeholder");
    expect(await rowsOf(user, field())).toEqual(["Acme", "Bolt", "Brio"]);
    for (const row of screen.getAllByRole("option")) {
      expect(row).toHaveAttribute("data-state", "unchecked");
    }
  });

  it("opens with Enter, Space or an arrow, and Escape leaves the choice as it was", async () => {
    const user = userEvent.setup();
    render(<Held start="ACME" />);
    await user.tab();
    expect(field()).toHaveFocus();
    for (const key of ["{Enter}", " ", "{ArrowDown}", "{ArrowUp}"]) {
      await user.keyboard(key);
      expect(screen.getByRole("listbox"), key).toBeVisible();
      await user.keyboard("{ArrowDown}{Escape}");
      expect(screen.queryByRole("listbox"), key).toBeNull();
      expect(field(), key).toHaveFocus();
    }
    expect(asked).not.toHaveBeenCalled();
    expect(field()).toHaveTextContent(/^Acme$/);
  });

  it("chooses with the arrows and Enter, and with a letter on the closed field", async () => {
    const user = userEvent.setup();
    render(<Held start="ACME" />);
    await user.tab();
    await user.keyboard("{Enter}{ArrowDown}{Enter}");
    expect(asked.mock.calls).toEqual([["BOLT"]]);
    await user.keyboard("br");
    expect(asked.mock.calls.at(-1)).toEqual(["BRIO"]);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(field()).toHaveTextContent(/^Brio$/);
  });

  it("says a label in the label's own language, open and closed", async () => {
    const user = userEvent.setup();
    render(
      <Held
        start="zh"
        options={[
          { value: "en", label: "English" },
          { value: "zh", label: "中文", lang: "zh-CN" },
        ]}
      />,
    );
    expect(screen.getByText("中文")).toHaveAttribute("lang", "zh-CN");
    await user.click(field());
    expect(screen.getByRole("option", { name: "中文" })).toHaveAttribute(
      "lang",
      "zh-CN",
    );
    expect(screen.getByRole("option", { name: "English" })).not.toHaveAttribute(
      "lang",
    );
  });

  it("keeps the words of the other choices to itself: they only give the field its width", () => {
    const { container } = render(<Held placeholder="Choose one" />);
    expect(field()).toHaveTextContent(/^All brands$/);
    expect(container.querySelector("[data-labels]")).toHaveAttribute(
      "data-labels",
      "Choose one\nAll brands\nAcme\nBolt\nBrio",
    );
  });

  it("is as wide as its own choice where the caller asks for that", () => {
    const { container } = render(<Held fitsChoice />);
    expect(field()).toHaveTextContent(/^All brands$/);
    expect(container.querySelector("[data-labels]")).toBeNull();
  });

  it("opens nothing while it is locked", async () => {
    const user = userEvent.setup();
    render(<Held start="ACME" disabled />);
    expect(field()).toBeDisabled();
    await user.click(field());
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("does not send the form it stands in", async () => {
    const sent = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    const user = userEvent.setup();
    render(
      <form onSubmit={sent}>
        <Held start="ACME" />
      </form>,
    );
    await user.click(field());
    await user.click(screen.getByRole("option", { name: "Bolt" }));
    await user.keyboard("{Enter}{ArrowDown}{Enter}");
    expect(asked.mock.calls).toEqual([["BOLT"], ["BRIO"]]);
    expect(sent).not.toHaveBeenCalled();
  });

  it("has no accessibility violations, open or closed", async () => {
    const user = userEvent.setup();
    render(<Held start="ACME" />);
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(field());
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
