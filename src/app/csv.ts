/**
 * CSV helpers (RFC 4180 style): fields separated by commas, rows by CRLF, quoted when needed.
 * Text typed by an operator (child or stop names) could start with "=", "+", "-" or "@" and be run
 * as a formula by a spreadsheet ("CSV injection"), so such fields get a leading apostrophe.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]|^\s|\s$/;

export function csvField(value: string | number): string {
  let s = String(value);
  if (typeof value === 'string' && FORMULA_START.test(s)) s = `'${s}`;
  return NEEDS_QUOTES.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows to CSV text. Starts with a UTF-8 byte order mark so Excel shows BM/中文 text correctly. */
export function toCsv(rows: readonly (readonly (string | number)[])[]): string {
  return `\uFEFF${rows.map((r) => r.map(csvField).join(',')).join('\r\n')}\r\n`;
}
