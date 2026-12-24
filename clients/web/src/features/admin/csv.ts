import type { ImportCells, ImportField } from './types';

export const MAX_ROWS = 500;

// Excel's "CSV UTF-8" is UTF-8; its plain "CSV" is the Windows code page, which is almost never valid UTF-8.
export function decodeText(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

// RFC 4180, as Excel and Google Sheets write it. Tabs separate the cells when they were copied straight out of a spreadsheet.
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const separator = /^[^\r\n,]*\t/.test(text) ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false; // inside quotes now
  let i = 0;
  const endCell = () => { row.push(cell); cell = ''; };
  const endRow = () => { endCell(); rows.push(row); row = []; };

  while (i < text.length) {
    const c = text[i++];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === separator) endCell();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i] === '\n') i++;
      endRow();
    } else cell += c;
  }
  if (quoted) throw new Error(`Row ${rows.length + 1} opens a quote (") that is never closed.`);
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

export const COLUMNS: { field: ImportField; label: string; required: boolean; help: string }[] = [
  { field: 'username', label: 'Username', required: true, help: '3 to 100 letters, digits, dots, dashes or underscores. A roll number works well.' },
  { field: 'fullName', label: 'Full name', required: true, help: 'As it should appear on marksheets.' },
  { field: 'email', label: 'Email', required: false, help: 'Optional.' },
  { field: 'password', label: 'Password', required: true, help: 'At least 6 characters. People can change it in Settings.' },
  { field: 'pin', label: 'PIN', required: false, help: '4 to 6 digits, asked for when an exam starts. Students need one.' },
  { field: 'role', label: 'Role', required: true, help: 'The name of a role, such as Student or Faculty.' },
  { field: 'department', label: 'Department', required: false, help: 'By name, as in College setup.' },
  { field: 'year', label: 'Year', required: false, help: 'By name. Students need a department, year and batch.' },
  { field: 'batch', label: 'Batch', required: false, help: 'By name.' },
];

export interface PersonRow { line: number; cells: ImportCells; problem: string | null }
export interface PeopleFile { rows: PersonRow[]; ignored: string[] }

const key = (header: string) => header.toLowerCase().replace(/[^a-z]/g, '');

// Turns the text into people, or throws an Error saying what is wrong with the file as a whole.
// Whether a person may be added is the server's decision; this only finds the columns.
export function readPeople(text: string): PeopleFile {
  if (text.startsWith('PK\u0003')) throw new Error('This is an Excel workbook. In Excel choose File, Save As, "CSV UTF-8", and import that file.');
  const [header = [], ...body] = parseCsv(text);
  const keys = header.map(key);
  const missing = COLUMNS.filter(c => c.required && !keys.includes(key(c.label)));
  if (missing.length > 0)
    throw new Error(`The first row must name the columns. Missing: ${missing.map(c => c.label).join(', ')}.`);
  const twice = COLUMNS.find(c => keys.filter(k => k === key(c.label)).length > 1);
  if (twice) throw new Error(`The column ${twice.label} appears twice.`);

  const at = COLUMNS.map(c => [c.field, keys.indexOf(key(c.label))] as const);
  const rows = body
    .map((cells, i): PersonRow => ({
      line: i + 2, // the header is row 1
      cells: Object.fromEntries(at.map(([field, index]) => [field, cells[index] ?? ''])) as ImportCells,
      problem: cells.slice(header.length).some(c => c.trim())
        ? 'This row has more cells than there are columns. Put values that contain a comma in quotes.' : null,
    }))
    .filter((_, i) => body[i].some(c => c.trim()));
  if (rows.length === 0) throw new Error('There are no people below the column names.');
  if (rows.length > MAX_ROWS) throw new Error(`This file has ${rows.length} people. Import up to ${MAX_ROWS} at a time.`);
  return { rows, ignored: header.filter((h, i) => h.trim() && !COLUMNS.some(c => key(c.label) === keys[i])).map(h => h.trim()) };
}

// Only the column names: sample people left in by mistake would become accounts with a known password.
export const TEMPLATE = `\uFEFF${COLUMNS.map(c => c.label).join(',')}\r\n`;
