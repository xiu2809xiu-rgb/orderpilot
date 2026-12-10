// What pdf.js itself finds when it parses a file: the real check of active
// content, which the byte scan only backs up. Run inside the reader's child
// process. Each call below was tried against the pinned pdfjs-dist (6.5.438):
//
//   getJSActions()      scripts in the names tree, in the catalog's /AA and in
//                       /OpenAction when it is a JavaScript action
//   hasJSActions()      scripts on form fields
//   page.getJSActions() scripts in a page's /AA
//   getAttachments()    embedded files in the names tree
//   annotations         a FileAttachment annotation; a widget's actions
//   getOpenAction()     an open action that is a destination or a print
//   isPureXfa           an XFA form with no page content of its own
//
// pdf.js does not report a /Launch or /SubmitForm action, an /OpenAction that
// is one of them, or an XFA form beside page content, and a password is only
// asked for when the empty one fails. The byte scan covers the first group by
// name; the password is a PasswordException from the load.

/** Annotation subtype numbers of pdf.js (AnnotationType). */
const FILE_ATTACHMENT = 17;

const has = (map) => map !== null && map !== undefined && map.size > 0;

/**
 * @param {import("pdfjs-dist").PDFDocumentProxy} pdf
 * @param {number} pageCount pages to look at (the cap has been applied already)
 * @returns {Promise<string[]>} findings, each a short word
 */
export async function pdfjsFindings(pdf, pageCount) {
  const findings = new Set();
  if (has(await pdf.getJSActions())) findings.add("javascript");
  if (await pdf.hasJSActions()) findings.add("javascript");
  if (has(await pdf.getAttachments())) findings.add("embedded_file");
  if ((await pdf.getOpenAction()) !== null) findings.add("open_action");
  if (pdf.isPureXfa) findings.add("xfa");

  for (let pageNo = 1; pageNo <= pageCount; pageNo += 1) {
    const page = await pdf.getPage(pageNo);
    if (has(await page.getJSActions())) findings.add("javascript");
    for (const annotation of await page.getAnnotations()) {
      if (
        annotation.annotationType === FILE_ATTACHMENT ||
        annotation.subtype === "FileAttachment"
      ) {
        findings.add("embedded_file");
      }
      if (annotation.actions && Object.keys(annotation.actions).length > 0) {
        findings.add("additional_actions");
      }
      if (annotation.jsAction || annotation.JS) findings.add("javascript");
    }
    page.cleanup();
  }
  return [...findings];
}
