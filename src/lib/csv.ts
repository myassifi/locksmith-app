// Spreadsheet apps run cells that start with these as formulas.
const formulaStart = /^[=+\-@\t\r]/;
const plainNumber = /^-?\d+(\.\d+)?$/;

/** One CSV cell: always quoted, quotes doubled, and text that looks like a formula defused. */
export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (formulaStart.test(text) && !plainNumber.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export const toCsv = (rows: unknown[][]) => rows.map((row) => row.map(csvCell).join(',')).join('\n');
