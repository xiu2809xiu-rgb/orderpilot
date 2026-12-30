export {
  DEMO_FILES,
  DEMO_REFERENCE_DATE,
  groundTruth,
  pickDemoFiles,
  renderDemoFile,
} from "./demo.js";
export type { DemoFile, GroundTruth } from "./demo.js";
export { generateDemoFiles } from "./files.js";
export type { GeneratedFile } from "./files.js";
export { layoutForCustomer } from "./facts-data.js";
export type { DocumentFacts } from "./facts.js";
export { DEMO_LABEL, DOCUMENT_KINDS, PO_LAYOUTS, fieldId } from "./model.js";
export type {
  BoxFractions,
  DocumentKind,
  LayoutId,
  PlacedField,
  PoLayout,
} from "./model.js";
export { renderDocument } from "./render.js";
export type { RenderOptions, RenderedDocument } from "./render.js";
export {
  VENDOR_PAPERS,
  pickVendorPapers,
  renderVendorPaper,
} from "./vendor-papers.js";
export type { VendorPaper, VendorPaperTruth } from "./vendor-papers.js";
export {
  HOLDOUT_PER_KIND,
  HOLDOUT_PER_LAYOUT,
  HOLDOUT_TYPE_KINDS,
  generateHoldoutFiles,
  generateHoldoutTypeFiles,
  holdoutStem,
  holdoutTypeStem,
  pickHoldout,
  pickHoldoutTypes,
} from "./holdout.js";
export type { HoldoutFile } from "./holdout.js";
export { HOLDOUT_FILE_NAME, writeHoldoutFolder } from "./holdout-folder.js";
export {
  TYPE_FIXTURES,
  drawTypeFixture,
  generateTypeFixtureFiles,
  renderTypeFixture,
} from "./type-fixtures.js";
export type { TypeFixture } from "./type-fixtures.js";
