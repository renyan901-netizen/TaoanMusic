import CryptoJS from 'crypto-js';

// Exact constants from lx-netease-music-mobile/src/utils/musicSdk/wy/utils/crypto.js
const WY_IV = CryptoJS.enc.Utf8.parse('0102030405060708');
const WY_PRESET_KEY = CryptoJS.enc.Utf8.parse('0CoJUm6Qyw8W8jud');
const WY_EAPI_KEY = CryptoJS.enc.Utf8.parse('e82ckenh8dichen8');

// Netease 1024-bit RSA Public Key modulus (hex) & exponent (0x010001)
// Extracted directly from the official PEM in lx-netease-music-mobile
const WY_RSA_MODULUS_HEX =
  '00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7';

// Pure-JS big-integer RSA modPow (base 2^15 limbs) for Android TV / Projector WebView 66 (no BigInt!)
const LIMB_BITS = 15;
const LIMB_BASE = 1 << LIMB_BITS;
const LIMB_MASK = LIMB_BASE - 1;

function hexToLimbs(hex: string): number[] {
  const clean = hex.replace(/^0+/, '') || '0';
  const limbs: number[] = [0];
  for (let i = 0; i < clean.length; i += 1) {
    let carry = parseInt(clean[i], 16) || 0;
    for (let j = 0; j < limbs.length; j += 1) {
      const v = (limbs[j] << 4) + carry;
      limbs[j] = v & LIMB_MASK;
      carry = v >>> LIMB_BITS;
    }
    while (carry > 0) {
      limbs.push(carry & LIMB_MASK);
      carry >>>= LIMB_BITS;
    }
  }
  return limbs;
}

function limbsToHex(limbs: number[]): string {
  const copy = limbs.slice();
  const chars: string[] = [];
  while (copy.length > 0) {
    let rem = 0;
    for (let i = copy.length - 1; i >= 0; i -= 1) {
      const cur = (rem << LIMB_BITS) + copy[i];
      copy[i] = Math.floor(cur / 16);
      rem = cur % 16;
    }
    chars.push(rem.toString(16));
    while (copy.length > 0 && copy[copy.length - 1] === 0) copy.pop();
  }
  return chars.length ? chars.reverse().join('') : '0';
}

function cmpLimbs(a: number[], b: number[]): number {
  let al = a.length;
  while (al > 1 && a[al - 1] === 0) al -= 1;
  let bl = b.length;
  while (bl > 1 && b[bl - 1] === 0) bl -= 1;
  if (al !== bl) return al - bl;
  for (let i = al - 1; i >= 0; i -= 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function subLimbsInPlace(a: number[], b: number[]) {
  let borrow = 0;
  for (let i = 0; i < a.length; i += 1) {
    let diff = a[i] - (b[i] || 0) - borrow;
    if (diff < 0) {
      diff += LIMB_BASE;
      borrow = 1;
    } else {
      borrow = 0;
    }
    a[i] = diff;
  }
  while (a.length > 1 && a[a.length - 1] === 0) a.pop();
}

function mulModLimbs(a: number[], b: number[], mod: number[]): number[] {
  const prod = new Array<number>(a.length + b.length).fill(0);
  for (let i = 0; i < a.length; i += 1) {
    const ai = a[i];
    if (ai === 0) continue;
    let carry = 0;
    for (let j = 0; j < b.length; j += 1) {
      const v = prod[i + j] + ai * b[j] + carry;
      prod[i + j] = v & LIMB_MASK;
      carry = Math.floor(v / LIMB_BASE);
    }
    if (carry) prod[i + b.length] += carry;
  }
  while (prod.length > 1 && prod[prod.length - 1] === 0) prod.pop();
  // Bitwise long-division remainder mod `mod`
  const rem: number[] = [0];
  for (let i = prod.length - 1; i >= 0; i -= 1) {
    const limb = prod[i];
    for (let bit = LIMB_BITS - 1; bit >= 0; bit -= 1) {
      let carry = (limb >>> bit) & 1;
      for (let j = 0; j < rem.length; j += 1) {
        const v = (rem[j] << 1) | carry;
        rem[j] = v & LIMB_MASK;
        carry = v >>> LIMB_BITS;
      }
      if (carry) rem.push(carry);
      if (cmpLimbs(rem, mod) >= 0) {
        subLimbsInPlace(rem, mod);
      }
    }
  }
  return rem;
}

function rsaModPowHex(baseHex: string, expNum: number, modHex: string): string {
  // Fast path: native BigInt on modern Chrome 67+ / Safari / Android 10+
  const BigIntFn = typeof globalThis !== 'undefined' ? (globalThis as unknown as { BigInt?: (v: string | number) => bigint }).BigInt : undefined;
  if (typeof BigIntFn === 'function') {
    let result = BigIntFn(1);
    const mod = BigIntFn('0x' + modHex);
    let b = BigIntFn('0x' + (baseHex || '0')) % mod;
    let e = BigIntFn(expNum);
    const zero = BigIntFn(0);
    const one = BigIntFn(1);
    while (e > zero) {
      if (e & one) result = (result * b) % mod;
      e >>= one;
      b = (b * b) % mod;
    }
    return result.toString(16).padStart(256, '0');
  }
  // Legacy fallback for WebView 66 (zero BigInt!)
  const mod = hexToLimbs(modHex);
  let base = hexToLimbs(baseHex || '0');
  let result: number[] = [1];
  let e = expNum;
  while (e > 0) {
    if (e & 1) result = mulModLimbs(result, base, mod);
    e >>>= 1;
    if (e > 0) base = mulModLimbs(base, base, mod);
  }
  return limbsToHex(result).padStart(256, '0');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 1 ? '0' + hex : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function uint8ToWordArray(bytes: Uint8Array): CryptoJS.lib.WordArray {
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    words[i >>> 2] |= bytes[i] << (24 - (i % 4) * 8);
  }
  return CryptoJS.lib.WordArray.create(words, bytes.length);
}

function wordArrayToUint8(wa: CryptoJS.lib.WordArray): Uint8Array {
  const len = wa.sigBytes;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = (wa.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff;
  }
  return out;
}

/**
 * Netease RSA-1024 NoPadding encryption using native BigInt
 */
export function wyRsaEncrypt(reversedSecretKey: string): string {
  const bytes = new TextEncoder().encode(reversedSecretKey);
  return rsaModPowHex(bytesToHex(bytes), 0x10001, WY_RSA_MODULUS_HEX);
}

/**
 * Netease WEAPI encryption (exact match to lx-netease-music-mobile)
 */
export function weapi(object: Record<string, unknown>): { params: string; encSecKey: string } {
  const text = JSON.stringify(object);
  const base62 = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let secretKey = '';
  const rand = new Uint8Array(16);
  crypto.getRandomValues(rand);
  for (let i = 0; i < 16; i++) {
    secretKey += base62[rand[i] % base62.length];
  }

  const firstPass = CryptoJS.AES.encrypt(text, WY_PRESET_KEY, {
    iv: WY_IV,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  }).toString();

  const secondPass = CryptoJS.AES.encrypt(firstPass, CryptoJS.enc.Utf8.parse(secretKey), {
    iv: WY_IV,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  }).toString();

  const reversed = secretKey.split('').reverse().join('');
  const encSecKey = wyRsaEncrypt(reversed);

  return {
    params: secondPass,
    encSecKey,
  };
}

/**
 * Netease EAPI encryption (exact match to lx-netease-music-mobile)
 */
export function eapi(url: string, object: Record<string, unknown>): { params: string } {
  const text = JSON.stringify(object);
  const message = `nobody${url}use${text}md5forencrypt`;
  const digest = CryptoJS.MD5(message).toString();
  const data = `${url}-36cd479b6b5-${text}-36cd479b6b5-${digest}`;
  const encrypted = CryptoJS.AES.encrypt(data, WY_EAPI_KEY, {
    mode: CryptoJS.mode.ECB,
    padding: CryptoJS.pad.Pkcs7,
  });
  return {
    params: encrypted.ciphertext.toString(CryptoJS.enc.Hex).toUpperCase(),
  };
}

/**
 * AES encrypt helper for LX Custom Source sandbox (`lx.utils.crypto.aesEncrypt`)
 */
export function aesEncryptBytes(
  buffer: Uint8Array | string,
  mode: string,
  key: Uint8Array | string,
  iv?: Uint8Array | string
): Uint8Array {
  const dataWa = typeof buffer === 'string' ? CryptoJS.enc.Utf8.parse(buffer) : uint8ToWordArray(buffer);
  const keyWa = typeof key === 'string' ? CryptoJS.enc.Utf8.parse(key) : uint8ToWordArray(key);
  const ivWa = iv ? (typeof iv === 'string' ? CryptoJS.enc.Utf8.parse(iv) : uint8ToWordArray(iv)) : undefined;

  const isEcb = mode.toLowerCase().includes('ecb');
  const encrypted = CryptoJS.AES.encrypt(dataWa, keyWa, {
    iv: isEcb ? undefined : ivWa,
    mode: isEcb ? CryptoJS.mode.ECB : CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });
  return wordArrayToUint8(encrypted.ciphertext);
}

/**
 * RSA NoPadding encrypt helper for LX Custom Source sandbox (`lx.utils.crypto.rsaEncrypt`)
 */
export function rsaEncryptBytes(buffer: Uint8Array | string): Uint8Array {
  const bytes = typeof buffer === 'string' ? new TextEncoder().encode(buffer) : buffer;
  return hexToBytes(rsaModPowHex(bytesToHex(bytes), 0x10001, WY_RSA_MODULUS_HEX));
}

/**
 * QQ Music zzcSign algorithm (exact match to lx-netease-music-mobile/src/utils/musicSdk/tx/utils/crypto.js)
 */
const TX_PART1_IDX = [23, 14, 6, 36, 16, 40, 7, 19];
const TX_PART2_IDX = [16, 1, 32, 12, 19, 27, 8, 5];
const TX_SCRAMBLE = [89, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143, 161, 121, 179];

export function zzcSign(text: string): string {
  const hashHex = CryptoJS.SHA1(text).toString(CryptoJS.enc.Hex).toUpperCase();
  const part1 = TX_PART1_IDX.filter((i) => i < 40)
    .map((i) => hashHex[i])
    .join('');
  const part2 = TX_PART2_IDX.map((i) => hashHex[i]).join('');

  const bytes = new Uint8Array(20);
  for (let i = 0; i < 20; i++) {
    bytes[i] = parseInt(hashHex.slice(i * 2, i * 2 + 2), 16) ^ TX_SCRAMBLE[i];
  }

  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  const b64Part = btoa(bin).replace(/[\\/+=]/g, '');
  return `zzc${part1}${b64Part}${part2}`.toLowerCase();
}

export function md5Hex(input: string): string {
  return CryptoJS.MD5(input).toString(CryptoJS.enc.Hex);
}
