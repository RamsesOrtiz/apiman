import crypto from 'node:crypto';

const N = 16_384;
const R = 8;
const P = 1;
const KEY_BYTES = 64;
const DUMMY_SALT = Buffer.from('apiman-fixed-dummy-salt');
const DUMMY_KEY = crypto.scryptSync('not-a-real-password', DUMMY_SALT, KEY_BYTES, { N, r: R, p: P });

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derived = await derive(password, salt, N, R, P);
  return `scrypt$N=${N},r=${R},p=${P}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export async function verifyPassword(password: string, encoded: string | undefined): Promise<boolean> {
  const parts = encoded?.split('$');
  const params = parts?.[1]?.match(/^N=(\d+),r=(\d+),p=(\d+)$/);
  const salt = parts?.[2] ? Buffer.from(parts[2], 'base64url') : DUMMY_SALT;
  const expected = parts?.[3] ? Buffer.from(parts[3], 'base64url') : DUMMY_KEY;
  const parsedN = Number(params?.[1]); const parsedR = Number(params?.[2]); const parsedP = Number(params?.[3]);
  const valid = parts?.[0] === 'scrypt' && params !== null && params !== undefined && salt.length === 16 && expected.length === KEY_BYTES && parsedN >= N && parsedN <= 262_144 && Number.isInteger(parsedN) && parsedR >= R && parsedR <= 16 && Number.isInteger(parsedR) && parsedP >= P && parsedP <= 4 && Number.isInteger(parsedP);
  const Nval = valid ? parsedN : N;
  const rval = valid ? parsedR : R;
  const pval = valid ? parsedP : P;
  let derived: Buffer;
  try {
    derived = await derive(password, salt, Nval, rval, pval);
  } catch {
    derived = await derive(password, DUMMY_SALT, N, R, P);
  }
  return valid && crypto.timingSafeEqual(derived, expected);
}

function derive(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEY_BYTES, { N: n, r, p }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
