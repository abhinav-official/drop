export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateCode(length = 6, random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(random() * CODE_ALPHABET.length);
    code += CODE_ALPHABET[idx];
  }
  return code;
}

export function isValidCode(code: string): boolean {
  if (code.length !== 6) return false;
  return [...code].every((c) => CODE_ALPHABET.includes(c));
}