// Reads the text of an Excel workbook (.xlsx) in the browser: a zip file with one XML file per sheet.
// Only what a form definition needs: no formulas, styles or dates.

const mostText = 30 * 1024 * 1024;

/** The rows of every sheet that have something in them, by the sheet's name in small letters. Undefined if it is no such workbook. */
export async function readWorkbook(bytes: Uint8Array<ArrayBuffer>): Promise<Record<string, string[][]> | undefined> {
  try {
    const files = entriesOf(bytes);
    let left = mostText;
    const open = async (name: string) => {
      const entry = files.get(name);
      if (!entry) return;
      const text = await unpack(entry, left);
      left -= text.length;
      if (text.includes('<!DOCTYPE')) throw new Error('not a workbook');
      const xml = new DOMParser().parseFromString(text, 'application/xml');
      if (xml.getElementsByTagName('parsererror').length) throw new Error('not XML');
      return xml;
    };
    const [book, links] = [await open('xl/workbook.xml'), await open('xl/_rels/workbook.xml.rels')];
    if (!book || !links) return;
    const targets = new Map(all(links, 'Relationship').map((link) => [link.getAttribute('Id'), link.getAttribute('Target') ?? '']));
    const shared = await open('xl/sharedStrings.xml');
    const texts = shared ? all(shared, 'si').map(textOf) : [];
    const sheets: Record<string, string[][]> = {};
    for (const sheet of all(book, 'sheet')) {
      const link = [...sheet.attributes].find(({ localName, prefix }) => localName === 'id' && prefix)?.value ?? '';
      const target = targets.get(link) ?? '';
      const xml = await open(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
      if (xml) sheets[(sheet.getAttribute('name') ?? '').trim().toLowerCase()] = rowsOf(xml, texts);
    }
    return sheets;
  } catch {
    return undefined;
  }
}

const all = (node: Document | Element, name: string) => [...node.getElementsByTagNameNS('*', name)];
/** The text of a cell, whose words may be styled one by one. Reading aids for Japanese are left out. */
const textOf = (node: Element) =>
  all(node, 't').filter((part) => part.parentElement?.localName !== 'rPh').map((part) => part.textContent).join('');

function rowsOf(xml: Document, texts: string[]) {
  const rows: string[][] = [];
  for (const row of all(xml, 'row')) {
    const cells: string[] = [];
    for (const cell of all(row, 'c')) {
      const column = columnOf(cell.getAttribute('r')) ?? cells.length;
      if (column > 500) continue;
      while (cells.length < column) cells.push('');
      cells[column] = valueOf(cell, texts).trim();
    }
    if (cells.some(Boolean)) rows.push(cells);
  }
  return rows;
}
/** "C7" is column 2. */
function columnOf(place: string | null) {
  const letters = place?.match(/^[A-Z]{1,3}/)?.[0];
  if (!letters) return undefined;
  return [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}
function valueOf(cell: Element, texts: string[]) {
  const type = cell.getAttribute('t');
  if (type === 'inlineStr') return textOf(cell);
  const value = all(cell, 'v')[0]?.textContent ?? '';
  if (type === 's') return texts[Number(value)] ?? '';
  if (type === 'b') return value === '1' ? 'TRUE' : 'FALSE';
  if (type === 'e') return '';
  return type === 'str' || !value ? value : String(Number(value)); // Excel stores 0.1 as 0.10000000000000001
}

type Entry = { packed: boolean; data: Uint8Array<ArrayBuffer> };
function entriesOf(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip file');
  const files = new Map<string, Entry>();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x02014b50 || view.getUint16(at + 8, true) & 1) throw new Error('damaged or locked');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const [name, extra, note] = [28, 30, 32].map((place) => view.getUint16(at + place, true)) as [number, number, number];
    const local = view.getUint32(at + 42, true);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (method === 0 || method === 8)
      files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), { packed: method === 8, data: bytes.subarray(start, start + size) });
    at += 46 + name + extra + note;
  }
  return files;
}
/** Stops at a limit, because a small file can unpack into an endless one. */
async function unpack({ packed, data }: Entry, most: number) {
  const stream = new Blob([data]).stream();
  const reader = (packed ? stream.pipeThrough(new DecompressionStream('deflate-raw')) : stream).getReader();
  const decoder = new TextDecoder();
  let [text, size] = ['', 0];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > most) {
      void reader.cancel();
      throw new Error('too large');
    }
    text += decoder.decode(value, { stream: true });
  }
}
