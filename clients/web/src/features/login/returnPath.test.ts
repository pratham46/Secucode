import { describe, expect, it } from 'vitest';
import { returnPath } from './LoginPage';

describe('returnPath', () => {
  it('keeps same-site paths and refuses anything else', () => {
    expect(returnPath('/exams/3/start?resume=5')).toBe('/exams/3/start?resume=5');
    expect(returnPath('//evil.example')).toBe('/');
    expect(returnPath('https://evil.example')).toBe('/');
    expect(returnPath('/login')).toBe('/');
    expect(returnPath(undefined)).toBe('/');
  });
});
