import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { loadSparkWords } from "../sparkTestKit";
import { SPARK_DICTATE_ID } from "../sparkIds";
import { DictationLanguagePicker } from "./DictationLanguagePicker";

beforeAll(loadSparkWords);

function Pair({ disabled }: { disabled: boolean }) {
  return (
    <>
      <DictationLanguagePicker
        language="en"
        onChange={vi.fn()}
        disabled={disabled}
      />
      <button id={SPARK_DICTATE_ID} type="button">
        mic
      </button>
    </>
  );
}

describe("the language picker", () => {
  it("gives focus to the microphone when it is locked while it holds focus", () => {
    const view = render(<Pair disabled={false} />);
    screen.getByRole("combobox", { name: "Dictation language" }).focus();
    expect(screen.getByRole("combobox")).toHaveFocus();
    view.rerender(<Pair disabled />);
    expect(screen.getByRole("button", { name: "mic" })).toHaveFocus();
  });

  it("leaves focus alone when it is locked while something else holds it", () => {
    const view = render(<Pair disabled={false} />);
    const other = document.createElement("input");
    document.body.append(other);
    other.focus();
    view.rerender(<Pair disabled />);
    expect(other).toHaveFocus();
    other.remove();
  });
});
