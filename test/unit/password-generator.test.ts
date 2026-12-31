import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PASSWORD_OPTIONS,
  generatePassword,
  passwordStrengthLabel,
} from '../../client/src/utils/passwordGenerator.ts';

test('generatePassword respects length bounds and guarantees enabled character classes', () => {
  const pwd = generatePassword({ length: 24, uppercase: true, lowercase: true, digits: true, symbols: true });
  assert.equal(pwd.length, 24);
  assert.match(pwd, /[A-Z]/);
  assert.match(pwd, /[a-z]/);
  assert.match(pwd, /[0-9]/);
  assert.match(pwd, /[!@#$%^&*()\-_=+\[\]{}?]/);

  const clampedLow = generatePassword({ length: 4, uppercase: false, lowercase: true, digits: false, symbols: false });
  assert.equal(clampedLow.length, 12);
  assert.match(clampedLow, /^[a-z]+$/);

  const clampedHigh = generatePassword({ length: 200, uppercase: true, lowercase: false, digits: true, symbols: false });
  assert.equal(clampedHigh.length, 64);
  assert.match(clampedHigh, /^[A-Z0-9]+$/);
});

test('generatePassword throws when no character set is enabled and yields unique outputs', () => {
  assert.throws(() => generatePassword({ length: 16, uppercase: false, lowercase: false, digits: false, symbols: false }));
  const a = generatePassword(DEFAULT_PASSWORD_OPTIONS);
  const b = generatePassword(DEFAULT_PASSWORD_OPTIONS);
  assert.notEqual(a, b);
  assert.equal(passwordStrengthLabel(a, DEFAULT_PASSWORD_OPTIONS), 'Very strong');
});
