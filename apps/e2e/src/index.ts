// Everything a spec needs, from one place. Import `test` and `expect` from
// here, never from "@playwright/test", so every page is watched.
export { callAs } from "./api.js";
export {
  closeHoldsOf,
  keepTheRecord,
  openHoldsOf,
  vendorDenies,
  type BankHold,
} from "./bank-holds.js";
export {
  axeFaults,
  expectNoAxeFaults,
  expectNoAxeFaultsInBothThemes,
} from "./axe.js";
export { attachToOrder, putInCabinet, sendDocument } from "./cabinet.js";
export { checkPage, SIZES } from "./check-page.js";
export { wordsAreCut } from "./cut-words.js";
export { decideTheFields } from "./decide-fields.js";
export { BASE_URL, apiUrl } from "./env.js";
export { moveFingers } from "./fingers.js";
export {
  changeDraft,
  coverNewOrder,
  holdNewOrderForStock,
  holdShortOrder,
  packOrder,
  revisePo,
  sendPiOfNewOrder,
  shortOrderToPack,
  storeNewDraft,
  submitNewOrder,
} from "./orders.js";
export {
  APART_MS,
  holdButton,
  holdDown,
  pressTwice,
  stagesOf,
  watchFill as watchHoldFill,
} from "./holds.js";
export { expect, test, type E2eOptions } from "./fixtures.js";
export { glideAt, holdGlides, letGlide, seenOf, type Place } from "./glides.js";
export { HELP_WALKS } from "./help-walks/index.js";
export { HelpWalker } from "./help-walker.js";
export { testWithNetwork } from "./network.js";
export {
  keepWhoIsSignedInBack,
  leaveAndComeBack,
  signInAtAnotherTab,
} from "./other-tab.js";
export { holdAnswers, holdBack, type HeldAnswers } from "./held-answers.js";
export {
  BLOCKS,
  fillOf,
  forgetFades,
  forgetFill,
  holdFades,
  keptBack,
  runsOutBy,
  sightOf,
  watchFill,
} from "./page-fills.js";
export {
  expectPageAt,
  isWhole,
  MOST_PIXELS,
  paperSight,
  type PaperSight,
} from "./paper-sight.js";
export {
  boxesIn,
  chooseField,
  MOST_PAGES,
  openLongOrder,
  openRead,
  openTallPaper,
  orderOfThreeShapes,
  pageOf,
  paperIn,
  READ_PAGES,
  sightAtRest,
  smallPage,
  vendorInvoice,
  viewerOf,
} from "./paper-viewer.js";
export { untilQuiet } from "./quiet.js";
export {
  chooseAttachment,
  chooseOrder,
  exportAsCsv,
  openItemsAndHoldTheRest,
  slowDownloads,
  slowUploads,
  tellTheReading,
  WAITING_MOMENTS,
  type ReadingMoment,
} from "./long-waits.js";
export { expectNoButton, expectRefused, type Method } from "./refusals.js";
export { SMOKE_PAGES, type SmokePage } from "./roles.js";
export { signInAs, type SignInOptions } from "./session.js";
export { cameAgain, cardsMoved, wordsMoved } from "./sights.js";
export {
  demoPaper,
  longOrder,
  packingListSheet,
  storeDemoInvoice,
  storeOrder,
  storeOrderToStart,
  storePackingList,
} from "./stored-documents.js";
export { expectRealPage } from "./real-page.js";
