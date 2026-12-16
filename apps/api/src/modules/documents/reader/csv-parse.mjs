// A small CSV parser (RFC 4180): quoted fields, a doubled quote for a quote,
// commas, line breaks inside quotes, and CRLF, LF or CR between records.
// Shared by the upload's CSV sniffer and the spreadsheet reader's child, so
// that what is checked is what is read. Plain JavaScript with a declaration
// file beside it (ADR 0082). It never throws on text: it answers with rows, or
// with the first limit the text went past, or says a quote was never closed.

/**
 * @param {string} text the whole file, without a byte order mark
 * @param {{ maxRows: number, maxColumns: number, maxRowChars: number }} limits
 */
export function parseCsv(text, limits) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let rowChars = 0;
  let sawAny = false;

  const endRow = () => {
    row.push(cell);
    cell = "";
    if (row.length > limits.maxColumns) return "columns";
    rows.push(row);
    row = [];
    rowChars = 0;
    return rows.length > limits.maxRows ? "rows" : null;
  };

  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    sawAny = true;
    rowChars += 1;
    if (rowChars > limits.maxRowChars) return { exceeded: "row_chars" };
    if (quoted) {
      if (char !== '"') {
        cell += char;
      } else if (text[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else {
        quoted = false;
      }
      continue;
    }
    if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
      if (row.length >= limits.maxColumns) return { exceeded: "columns" };
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[at + 1] === "\n") at += 1;
      const exceeded = endRow();
      if (exceeded !== null) return { exceeded };
    } else {
      cell += char;
    }
  }
  if (quoted) return { unterminated: true };
  // A last record with no line break after it.
  if (sawAny && (cell !== "" || row.length > 0)) {
    const exceeded = endRow();
    if (exceeded !== null) return { exceeded };
  }
  return { rows };
}
