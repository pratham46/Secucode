import { describe, expect, it } from 'vitest';
import { decodeText, parseCsv, readPeople } from './csv';

describe('parseCsv', () => {
  it('reads quotes, doubled quotes, commas and line breaks inside a cell', () => {
    expect(parseCsv('a,"Kulkarni, Asha","say ""hi""","two\r\nlines",z\r\nb,,,,\r\n')).toEqual([
      ['a', 'Kulkarni, Asha', 'say "hi"', 'two\r\nlines', 'z'],
      ['b', '', '', '', ''],
    ]);
  });

  it('accepts LF, CRLF and CR line ends, with or without one at the end', () => {
    for (const end of ['\n', '\r\n', '\r']) {
      expect(parseCsv(`a,b${end}c,d`)).toEqual([['a', 'b'], ['c', 'd']]);
      expect(parseCsv(`a,b${end}c,d${end}`)).toEqual([['a', 'b'], ['c', 'd']]);
    }
  });

  it('drops the byte order mark Excel writes, even before a quote', () => {
    expect(parseCsv('\uFEFF"user name",b')).toEqual([['user name', 'b']]);
  });

  it('keeps every cell as text', () => {
    expect(parseCsv('0042,=1+1, spaced ,1e5')).toEqual([['0042', '=1+1', ' spaced ', '1e5']]);
  });

  it('treats a quote in the middle of a cell as a plain character', () => {
    expect(parseCsv('5" pipe,b')).toEqual([['5" pipe', 'b']]);
  });

  it('splits on tabs when cells were copied from a spreadsheet', () => {
    expect(parseCsv('a\tb, c\n1\t2')).toEqual([['a', 'b, c'], ['1', '2']]);
  });

  it('refuses a quote that is never closed instead of swallowing the rest of the file', () => {
    expect(() => parseCsv('a,b\n"open,c\nd,e')).toThrow(/row 2/i);
  });

  it('reads nothing from an empty file', () => {
    expect(parseCsv('')).toEqual([]);
    expect(parseCsv('\uFEFF')).toEqual([]);
  });
});

describe('readPeople', () => {
  const header = 'Username,Full name,Email,Password,PIN,Role,Department,Year,Batch';

  it('maps columns by name in any order, case and spacing', () => {
    const r = readPeople('ROLE,full_name,User Name,password\nFaculty,Rahul Patil,rahul,Secret1');
    expect(r.rows).toEqual([{
      line: 2, problem: null,
      cells: { username: 'rahul', fullName: 'Rahul Patil', email: '', password: 'Secret1', pin: '', role: 'Faculty', department: '', year: '', batch: '' },
    }]);
  });

  it('numbers rows as the spreadsheet does and skips blank ones', () => {
    const r = readPeople(`${header}\na,A,,p,,Faculty,,,\n,,,,,,,,\n\nb,B,,p,,Faculty,,,`);
    expect(r.rows.map(x => [x.line, x.cells.username])).toEqual([[2, 'a'], [5, 'b']]);
  });

  it('marks a row with more cells than the header, whose values are in the wrong columns', () => {
    const r = readPeople(`${header}\nasha,Kulkarni, Asha,a@b,Secret1,1234,Student,CSE,TE,A1`);
    expect(r.rows[0].problem).toMatch(/more cells/i);
    expect(readPeople(`${header}\na,A,,p,,Faculty,,,,,`).rows[0].problem).toBeNull(); // trailing blanks are fine
  });

  it('names the missing columns, never the cells it found instead', () => {
    const attempt = () => readPeople('neha,Neha Sharma,Secret1,Student');
    expect(attempt).toThrow(/Username, Full name, Password, Role/);
    expect(attempt).not.toThrow(/Secret1/);
  });

  it('says which columns it will not import', () => {
    expect(readPeople('Username,Full name,Password,Role,Mobile\na,A,p,Faculty,99').ignored).toEqual(['Mobile']);
  });

  it('refuses a column that appears twice, an empty list, too many people and an Excel workbook', () => {
    expect(() => readPeople('Username,Full name,Password,Role,username\na,A,p,Faculty,b')).toThrow(/Username.*twice/);
    expect(() => readPeople(header)).toThrow(/no people/i);
    expect(() => readPeople(`${header}\n${'a,A,,p,,Faculty,,,\n'.repeat(501)}`)).toThrow(/501.*500/);
    expect(() => readPeople('PK\u0003\u0004...')).toThrow(/CSV UTF-8/);
  });
});

describe('decodeText', () => {
  it('reads UTF-8, and the Windows encoding of a plain "CSV" export', () => {
    expect(decodeText(new TextEncoder().encode('नेहा'))).toBe('नेहा');
    expect(decodeText(new Uint8Array([0x4a, 0x6f, 0x73, 0xe9]))).toBe('José');
  });
});
