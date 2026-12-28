// Tables as text files. Pure, so the same rules run in the browser and on the server.

export const separators = [',', ';', '\t'] as const;
export type Separator = (typeof separators)[number];

/** Spreadsheet programs run a cell that begins like this as a formula. An apostrophe in front keeps it text. */
const formula = /^[=+\-@\t\r]/;
export const asText = (text: string) => (formula.test(text) ? `'${text}` : text);
const withoutApostrophe = (text: string) => (text.startsWith("'") && formula.test(text.slice(1)) ? text.slice(1) : text);

/** The mark at the start tells Excel that the file holds Arabic (UTF-8). */
export const writeCsv = (rows: string[][], separator: Separator) =>
  '\uFEFF' +
  rows
    .map((row) => row.map((cell) => (/["\r\n,;\t]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(separator) + '\r\n')
    .join('');

/** Rows of cells, one per record and with empty ones kept, so that numbers match what a spreadsheet shows. Undefined if a quote never ends. */
export function readCsv(text: string): string[][] | undefined {
  const named = text.match(/^\uFEFF?sep=([,;\t])\r?\n/i); // a line some programs write for Excel
  const body = text.slice(named?.[0].length ?? 0).replace(/^\uFEFF/, '');
  const separator = named?.[1] ?? likelySeparator(body);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(withoutApostrophe(cell.trim()));
    cell = '';
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (body[i + 1] === '"') cell += body[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (c === separator) endCell();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && body[i + 1] === '\n') i++;
      endRow();
    } else cell += c;
  }
  if (quoted) return undefined;
  if (cell || row.length) endRow();
  return rows;
}
/** The one found most in the first line, outside quotes. */
function likelySeparator(text: string): Separator {
  const first = text.replace(/"[^"]*"/g, '').split(/[\r\n]/, 1)[0]!;
  const count = (separator: Separator) => first.split(separator).length;
  return separators.reduce((best, one) => (count(one) > count(best) ? one : best));
}

/** Excel saves a plain CSV in the computer's own old alphabet. That one is a guess, so people are told. */
export function decodeText(bytes: Uint8Array): { text: string; guessed: boolean } {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : undefined;
  try {
    return { text: new TextDecoder(utf16 ?? 'utf-8', { fatal: true }).decode(bytes), guessed: false };
  } catch {
    return { text: new TextDecoder('windows-1256').decode(bytes), guessed: true };
  }
}
