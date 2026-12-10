import nacl from "tweetnacl";
// Home Pro license core — shared by the admin page (browser) and the unit tests.
// Pure JS (BigInt + a small SHA-256/HMAC), no WebCrypto, so it runs from file:// too.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // 32 chars, no 0/1/I/O
const EPOCH_DAY = 19723; // 2024-01-01 as days since 1970-01-01

// ---------- SHA-256 ----------
function sha256Bytes(bytes) {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const msg = Array.from(bytes);
  const bitLen = msg.length * 8;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  const hi = Math.floor(bitLen / 4294967296), lo = bitLen >>> 0;
  msg.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
  msg.push((lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < msg.length; i += 64) {
    const w = new Array(64).fill(0);
    for (let j = 0; j < 16; j++) w[j] = (msg[i + 4 * j] << 24) | (msg[i + 4 * j + 1] << 16) | (msg[i + 4 * j + 2] << 8) | msg[i + 4 * j + 3];
    for (let j = 16; j < 64; j++) {
      const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let j = 0; j < 64; j++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[j] + w[j]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  const out = [];
  H.forEach(x => out.push((x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255));
  return out;
}

function utf8(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

function normDevice(s) { return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
function todayDayNumber() { return Math.floor(Date.now() / 86400000) - EPOCH_DAY; }

// ---------- v2 codes: Ed25519 (public key only in the app) ----------
const PUB_B64 = "LHQ48Ra/zWyn2+/KcaqBa2lT3ZHUpyo//0I6VF2v3Wo=";
const V2_LEN = 106; // 66 bytes (2 expiry + 64 signature) as base32

function b64ToBytes(b) { const bin = atob(b); const o = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i); return o; }

function decodeBytes(codeRaw, n) {
  const s = normDevice(codeRaw);
  const bytes = new Uint8Array(n);
  let acc = 0, bits = 0, k = 0;
  for (let i = 0; i < s.length; i++) {
    const idx = ALPHABET.indexOf(s[i]);
    if (idx < 0) return null;
    acc = ((acc << 5) | idx) & 0xffffff; bits += 5;
    while (bits >= 8 && k < n) { bits -= 8; bytes[k++] = (acc >> bits) & 255; }
  }
  return k === n ? bytes : null;
}

const V3_LEN = 109; // 68 bytes (4 expiry minutes + 64 signature) as base32
const LIFETIME_MIN = 0xFFFFFFFF;

// Result: { ok, lifetime, expiryMs } (expiryMs null for lifetime) or { ok:false, reason }.
// nowMs lets the caller use its own clock (the app uses the later of now and last seen).
function verifyCode(deviceRaw, codeRaw, nowMs) {
  const now = nowMs == null ? Date.now() : nowMs;
  const len = normDevice(codeRaw).length;
  const dev = normDevice(deviceRaw);
  const pub = b64ToBytes(PUB_B64);
  if (len === V3_LEN) {
    const b = decodeBytes(codeRaw, 68);
    if (!b) return { ok: false, reason: "bad-format" };
    const expMin = ((b[0] * 16777216) + (b[1] << 16) + (b[2] << 8) + b[3]) >>> 0;
    const msg = new Uint8Array(utf8("HP3|" + dev + "|" + expMin));
    let good = false;
    try { good = nacl.sign.detached.verify(msg, b.subarray(4), pub); } catch (e) { good = false; }
    if (!good) return { ok: false, reason: "bad-signature" };
    if (expMin === LIFETIME_MIN) return { ok: true, lifetime: true, expiryMs: null };
    const ms = expMin * 60000;
    if (now >= ms) return { ok: false, reason: "expired", expiryMs: ms };
    return { ok: true, lifetime: false, expiryMs: ms };
  }
  if (len === V2_LEN) {
    const b = decodeBytes(codeRaw, 66);
    if (!b) return { ok: false, reason: "bad-format" };
    const expiryDays = (b[0] << 8) | b[1];
    const msg = new Uint8Array(utf8("HP2|" + dev + "|" + expiryDays));
    let good = false;
    try { good = nacl.sign.detached.verify(msg, b.subarray(2), pub); } catch (e) { good = false; }
    if (!good) return { ok: false, reason: "bad-signature" };
    const ms = (EPOCH_DAY + expiryDays + 1) * 86400000; // valid through the end of that UTC day
    if (now >= ms) return { ok: false, reason: "expired", expiryMs: ms };
    return { ok: true, lifetime: false, expiryMs: ms };
  }
  return { ok: false, reason: "bad-format" };
}

function dayToDate(dayNum) { return new Date((EPOCH_DAY + dayNum) * 86400000); }

export { verifyCode, normDevice, dayToDate, todayDayNumber, ALPHABET, sha256Bytes };
