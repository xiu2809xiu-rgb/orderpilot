import type { LayoutId } from "../model.js";
import { drawBoxed } from "./boxed.js";
import { drawBranded } from "./branded.js";
import { drawHouse } from "./house.js";
import type { DrawLayout } from "./kit.js";
import { drawLetter } from "./letter.js";
import { drawTableLayout } from "./table.js";
import { drawVendor } from "./vendor.js";

export const LAYOUTS: Readonly<Record<LayoutId, DrawLayout>> = {
  boxed: drawBoxed,
  letter: drawLetter,
  table: drawTableLayout,
  branded: drawBranded,
  house: drawHouse,
  vendor: drawVendor,
};
