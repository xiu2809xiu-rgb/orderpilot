// Everything a spec needs, from one place. Import `test` and `expect` from
// here, never from "@playwright/test", so every page is watched.
export { callAs } from "./api.js";
export { checkPage, SIZES, WCAG_TAGS } from "./check-page.js";
export { wordsAreCut } from "./cut-words.js";
export { decideTheFields } from "./decide-fields.js";
export { BASE_URL, apiUrl } from "./env.js";
export { changeDraft, storeNewDraft, submitNewOrder } from "./orders.js";
export { expect, test, type E2eOptions } from "./fixtures.js";
export { glideAt, holdGlides, letGlide, seenOf, type Place } from "./glides.js";
export { testWithNetwork } from "./network.js";
export {
  BLOCKS,
  cameAgain,
  fillOf,
  forgetFades,
  holdAnswers,
  holdFades,
  keptBack,
  movedBetween,
  watchFill,
  wordsOn,
  type Fill,
  type Standing,
  type Words,
} from "./page-fills.js";
export { expectNoAxeFaults } from "./no-axe-faults.js";
export { untilQuiet } from "./quiet.js";
export {
  chooseAttachment,
  chooseOrder,
  exportAsCsv,
  openItemsAndHoldTheRest,
  slowUploads,
  tellTheReading,
  WAITING_MOMENTS,
  type ReadingMoment,
} from "./long-waits.js";
export { expectNoButton, expectRefused, type Method } from "./refusals.js";
export { SMOKE_PAGES, type SmokePage } from "./roles.js";
export { signInAs, type SignInOptions } from "./session.js";
export { expectRealPage } from "./real-page.js";
