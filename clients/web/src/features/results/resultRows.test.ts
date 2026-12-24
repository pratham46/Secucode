import { describe, expect, it } from 'vitest';
import { csvFileName, filterRows, marksheetCsv, sortRows, toCsv, verdict } from './resultRows';
import type { ResultRowDto } from './types';

const row = (studentName: string, r: Partial<ResultRowDto> = {}): ResultRowDto => ({
  studentId: 1, studentName, username: studentName.toLowerCase(), attemptId: 1, status: 'Submitted', submittedAt: '2026-12-24T08:00:00Z',
  marks: 5, maxMarks: 10, percent: 50, passed: true, overridden: false, needsMarking: false, strikes: 0, ...r,
});
const absent = (name: string) => row(name, { status: 'Absent', attemptId: null, submittedAt: null, marks: null, maxMarks: null, percent: null, passed: null });
const order = (rows: ResultRowDto[]) => rows.map(r => r.studentName);

describe('verdict', () => {
  it('says absent only once the exam is over', () => {
    expect(verdict(absent('A'), true)).toBe('Absent');
    expect(verdict(absent('A'), false)).toBe('Not started');
  });
  it('tells waiting for the grader from waiting for a person', () => {
    const unmarked = { marks: null, percent: null, passed: null };
    expect(verdict(row('A', unmarked), true)).toBe('Being marked');
    expect(verdict(row('A', { ...unmarked, needsMarking: true }), true)).toBe('Needs marking');
    expect(verdict(row('A', { ...unmarked, status: 'InProgress' }), true)).toBe('Working');
    expect(verdict(row('A', { passed: false }), true)).toBe('Failed');
  });
});

describe('sorting and filtering', () => {
  const rows = [absent('Asha'), row('Bina', { percent: 90, strikes: 2 }), row('Chirag', { percent: 5, passed: false }), row('Dev', { percent: 90 })];
  it('keeps students without marks last in both directions and breaks ties by name', () => {
    expect(order(sortRows(rows, { key: 'percent', descending: true }))).toEqual(['Bina', 'Dev', 'Chirag', 'Asha']);
    expect(order(sortRows(rows, { key: 'percent', descending: false }))).toEqual(['Chirag', 'Bina', 'Dev', 'Asha']);
    expect(order(sortRows(rows, { key: 'strikes', descending: true }))).toEqual(['Bina', 'Chirag', 'Dev', 'Asha']);
    expect(order(sortRows(rows, { key: 'studentName', descending: true }))).toEqual(['Dev', 'Chirag', 'Bina', 'Asha']);
  });
  it('searches names and usernames inside a group', () => {
    expect(order(filterRows(rows, ' CHI ', 'all'))).toEqual(['Chirag']);
    expect(order(filterRows(rows, '', 'passed'))).toEqual(['Bina', 'Dev']);
    expect(order(filterRows(rows, 'bina', 'failed'))).toEqual([]);
    expect(order(filterRows(rows, '', 'absent'))).toEqual(['Asha']);
  });
});

describe('CSV', () => {
  it('quotes separators, quotes and line breaks', () => {
    expect(toCsv([['a,b', 'say "hi"', 'x\ny', 1.5, null]])).toBe('"a,b","say ""hi""","x\ny",1.5,\r\n');
  });
  it('turns formulas into text', () => {
    expect(toCsv([['=1+1', '+91', '-5', '@SUM(A1)', '\t=1', ' =1', 'a=b']])).toBe("'=1+1,'+91,'-5,'@SUM(A1),'\t=1,' =1,a=b\r\n");
    expect(toCsv([['=HYPERLINK("http://x","y")']])).toBe('"\'=HYPERLINK(""http://x"",""y"")"\r\n');
  });
  it('writes a line per student, with blanks for the absent', () => {
    const lines = marksheetCsv([row('=cmd', { overridden: true, strikes: 1, percent: 50.25 }), absent('Asha')], true).split('\r\n');
    expect(lines[0]).toBe('Name,Username,Marks,Out of,Percent,Result,Marked by hand,Strikes,Submitted');
    expect(lines[1]).toMatch(/^'=cmd,'=cmd,5,10,50\.25,Passed,Yes,1,2026-12-24 \d\d:\d\d:\d\d$/);
    expect(lines[2]).toBe('Asha,asha,,,,Absent,,,');
  });
  it('makes a safe file name', () => {
    expect(csvFileName('DSA: Lab / Test #2')).toBe('DSA-Lab-Test-2-results.csv');
    expect(csvFileName('***')).toBe('exam-results.csv');
  });
});
