import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { expect, it } from "vitest";
import { fakeMotion } from "@/test/fakeMotion";
import { Tabs, TabsList, TabsTrigger } from "./tabs";

it("lets the highlight of a strip of tabs glide to the tab a person picks", async () => {
  const runs = fakeMotion();
  const own = createRef<HTMLDivElement>();
  render(
    <Tabs defaultValue="first">
      <TabsList ref={own} aria-label="Two">
        <TabsTrigger value="first">First</TabsTrigger>
        <TabsTrigger value="second">Second</TabsTrigger>
      </TabsList>
    </Tabs>,
  );
  const strip = screen.getByRole("tablist");
  // A page may hold the strip as well, to scroll its open tab into view.
  expect(own.current).toBe(strip);
  await waitFor(() => {
    expect(strip).toHaveAttribute("data-glides");
  });
  const second = screen.getByRole("tab", { name: "Second" });
  await userEvent.click(second);
  await waitFor(() => {
    expect(second).toHaveAttribute("data-glide", "on");
  });
  expect(runs.map((run) => run.entry)).toEqual([second, second]);
});
