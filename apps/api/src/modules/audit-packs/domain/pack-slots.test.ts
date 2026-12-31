import { expect, it } from "vitest";
import { PackSlots } from "./pack-slots.js";

it("gives one place to a sign-in, and as many as there are", () => {
  const slots = new PackSlots(2);
  const first = slots.take("mei");
  expect(first).not.toBeNull();
  expect(slots.take("mei")).toBeNull();
  expect(slots.take("grace")).not.toBeNull();
  expect(slots.take("priya")).toBeNull();
  first?.();
  expect(slots.take("priya")).not.toBeNull();
});

it("takes a place back once, however often it is given back", () => {
  const slots = new PackSlots(1);
  const mine = slots.take("mei");
  mine?.();
  const next = slots.take("grace");
  expect(next).not.toBeNull();
  // The one who had it before has no say in who has it now.
  mine?.();
  expect(slots.take("priya")).toBeNull();
});
