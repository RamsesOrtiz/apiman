export interface PasswordOptions {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  digits: boolean;
  symbols: boolean;
}

export const DEFAULT_PASSWORD_OPTIONS: PasswordOptions = {
  length: 20,
  uppercase: true,
  lowercase: true,
  digits: true,
  symbols: true,
};

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const SYMBOLS = '!@#$%^&*()-_=+[]{}?';

function randomInt(maxExclusive: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0xffffffff / maxExclusive) * maxExclusive;
  let val = 0;
  do {
    crypto.getRandomValues(buf);
    val = buf[0]!;
  } while (val >= limit);
  return val % maxExclusive;
}

export function generatePassword(options: PasswordOptions): string {
  const length = Math.min(64, Math.max(12, Math.floor(options.length)));
  const sets: string[] = [];
  if (options.uppercase) sets.push(UPPER);
  if (options.lowercase) sets.push(LOWER);
  if (options.digits) sets.push(DIGITS);
  if (options.symbols) sets.push(SYMBOLS);
  if (sets.length === 0) {
    throw new Error('Select at least one character set.');
  }

  const allChars = sets.join('');
  const chars: string[] = [];

  // Guarantee at least one character from every enabled set.
  for (const set of sets) {
    chars.push(set[randomInt(set.length)]!);
  }
  while (chars.length < length) {
    chars.push(allChars[randomInt(allChars.length)]!);
  }

  // Fisher-Yates shuffle using CSPRNG.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  return chars.join('');
}

export function passwordStrengthLabel(password: string, options: PasswordOptions): 'Strong' | 'Very strong' {
  const enabledSets = [options.uppercase, options.lowercase, options.digits, options.symbols].filter(Boolean).length;
  if (password.length >= 20 && enabledSets >= 3) return 'Very strong';
  if (password.length >= 16 && enabledSets >= 4) return 'Very strong';
  return 'Strong';
}
