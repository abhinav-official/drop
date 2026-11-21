import { describe, it, expect } from 'vitest';
import { generateCode, isValidCode, CODE_ALPHABET } from '../src/lib/code';

describe('code generator', () => {
  it('generates 6 characters by default', () => {
    const c = generateCode();
    expect(c).toHaveLength(6);
  });

  it('uses only allowed alphabet', () => {
    for (let i = 0; i < 100; i++) {
      const c = generateCode();
      for (const ch of c) expect(CODE_ALPHABET).toContain(ch);
    }
  });

  it('no confusing characters', () => {
    for (const bad of ['0', 'O', 'I', '1', 'L']) {
      expect(CODE_ALPHABET).not.toContain(bad);
    }
  });

  it('respects length', () => {
    expect(generateCode(4)).toHaveLength(4);
  });

  it('deterministic with provided random', () => {
    const r = () => 0;
    expect(generateCode(3, r)).toBe('AAA');
  });

  it('isValidCode accepts valid', () => {
    expect(isValidCode('ABCDEF')).toBe(true);
  });

  it('isValidCode rejects wrong length', () => {
    expect(isValidCode('ABC')).toBe(false);
  });

  it('isValidCode rejects invalid chars', () => {
    expect(isValidCode('ABC0EF')).toBe(false);
  });
});