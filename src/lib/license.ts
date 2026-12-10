// @ts-ignore plain JS module shared with the admin page
import { verifyCode, normDevice, sha256Bytes, ALPHABET, dayToDate, todayDayNumber } from "./licenseCore.js";

const K_DEV = "hp.deviceId";
const K_CODE = "hp.licCode";
const K_BLOCK = "hp.licBlocked";
const K_SEEN = "hp.lastSeen";
const K_TOKEN = "hp.devToken";
const K_SRVEXP = "hp.licSrvExpired";
const K_SRVEXT = "hp.licSrvExt"; // server-extended expiry: "life" or epoch ms (set when the owner marks a customer paid or reissues)

export type LicState =
  | { status: "ok"; daysLeft: number; expires: string; device: string; lifetime: boolean; msLeft: number | null }
  | { status: "none" | "expired" | "invalid" | "blocked"; device: string; message?: string };

function fromHash(seed: string): string {
  const bytes = sha256Bytes(Array.from(new TextEncoder().encode(seed)));
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[bytes[i] & 31];
  return "POS" + s;
}
function fmt(id: string) { return `${id.slice(0, 3)}-${id.slice(3, 7)}-${id.slice(7)}`; }

let cachedDevice = "";
export async function getDeviceId(): Promise<string> {
  if (cachedDevice) return cachedDevice;
  let id = localStorage.getItem(K_DEV) || "";
  if (!id) {
    let seed = "";
    try {
      const mod = await Promise.race([
        import("@capacitor/device").then(m => m.Device.getId()),
        new Promise<null>(r => setTimeout(() => r(null), 2500)),
      ]);
      seed = (mod as any)?.identifier || "";
    } catch { /* browser */ }
    if (!seed) seed = "rnd-" + Math.random().toString(36).slice(2) + Date.now();
    id = fromHash("hp|" + seed);
    localStorage.setItem(K_DEV, id);
  }
  cachedDevice = fmt(id);
  return cachedDevice;
}

function stampSeen(): number {
  const now = Date.now();
  const prev = Number(localStorage.getItem(K_SEEN) || 0);
  const eff = Math.max(now, prev); // clock rolled back? keep the later time
  localStorage.setItem(K_SEEN, String(eff));
  return eff;
}

export async function checkLicense(): Promise<LicState> {
  const device = await getDeviceId();
  const code = localStorage.getItem(K_CODE) || "";
  if (!code) return { status: "none", device };
  if (localStorage.getItem(K_BLOCK) === "1") return { status: "blocked", device };
  const eff = stampSeen();
  const r = verifyCode(device, code, eff);
  const ext = localStorage.getItem(K_SRVEXT) || "";
  const extLife = ext === "life";
  const extMs = extLife ? Infinity : Number(ext) || 0;
  const extValid = extLife || extMs > eff;
  if (!r.ok && !(r.reason === "expired" && extValid && localStorage.getItem(K_SRVEXP) !== "1")) {
    return { status: r.reason === "expired" ? "expired" : "invalid", device };
  }
  if (localStorage.getItem(K_SRVEXP) === "1") return { status: "expired", device }; // server said this license ended
  let expiryMs: number | null = r.ok ? (r.lifetime ? null : r.expiryMs ?? null) : 0;
  if (extValid && (expiryMs === null ? false : extMs > expiryMs)) expiryMs = extLife ? null : extMs;
  if (expiryMs === null) return { status: "ok", daysLeft: 99999, expires: "مدى الحياة", device, lifetime: true, msLeft: null };
  const msLeft = expiryMs - eff;
  const d = new Date(expiryMs);
  const expires = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { status: "ok", daysLeft: Math.ceil(msLeft / 86400000), expires, device, lifetime: false, msLeft };
}

export async function activate(codeRaw: string): Promise<LicState> {
  const device = await getDeviceId();
  const r = verifyCode(device, codeRaw, Math.max(Date.now(), Number(localStorage.getItem(K_SEEN) || 0)));
  if (!r.ok) {
    const msg: Record<string, string> = {
      "bad-format": "الكود غير مكتمل. انسخه كامل من الرسالة والصقه.",
      "bad-signature": "الكود ده مش لجهازك. اتأكد إنك بعت كود الجهاز الصح.",
      "bad-version": "الكود قديم. اطلب كود جديد.",
      expired: "الكود ده منتهي. اطلب كود جديد.",
    };
    return { status: r.reason === "expired" ? "expired" : "invalid", device, message: msg[r.reason] || "الكود غير صحيح" };
  }
  localStorage.setItem(K_CODE, codeRaw.toUpperCase());
  localStorage.removeItem(K_BLOCK);
  localStorage.removeItem(K_TOKEN);
  localStorage.removeItem(K_SRVEXP);
  localStorage.removeItem(K_SRVEXT);
  void registerDevice(); // best effort: binds this phone to the server, retried later if offline
  return checkLicense();
}

function withTimeout<T>(p: PromiseLike<T>, ms: number): Promise<T> {
  return Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
}

// Licensing project: separate from the sync backend. Public key only; every call is checked server-side.
const LIC_URL = "https://tjgoofdlwihkqgyfwuvx.supabase.co";
const LIC_KEY = "sb_publishable_MsgCrTZ4z5QdjA0rw9BOvg_IlZiGL8K";
function licFetch(path: string, body: unknown): Promise<Response> {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const t = setTimeout(() => ctrl && ctrl.abort(), 8000);
  return fetch(LIC_URL + path, {
    method: "POST",
    signal: ctrl ? ctrl.signal : undefined,
    headers: { apikey: LIC_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).finally(() => clearTimeout(t));
}

function applyFlag(flag: boolean, expired?: boolean, j?: any): boolean {
  const wasBlocked = localStorage.getItem(K_BLOCK) === "1";
  if (flag) localStorage.setItem(K_BLOCK, "1"); else localStorage.removeItem(K_BLOCK);
  let changed = wasBlocked !== flag;
  if (typeof expired === "boolean") {
    const was = localStorage.getItem(K_SRVEXP) === "1";
    if (expired) localStorage.setItem(K_SRVEXP, "1"); else localStorage.removeItem(K_SRVEXP);
    if (was !== expired) changed = true;
    const prevExt = localStorage.getItem(K_SRVEXT) || "";
    let nextExt = "";
    if (!expired && j) {
      if (j.lifetime === true) nextExt = "life";
      else if (typeof j.expiresAt === "string" && Date.parse(j.expiresAt) > 0) nextExt = String(Date.parse(j.expiresAt));
    }
    if (nextExt) localStorage.setItem(K_SRVEXT, nextExt); else localStorage.removeItem(K_SRVEXT);
    if (prevExt !== nextExt) changed = true;
  }
  return changed;
}

// Trades the owner-signed code for a device token. Returns true if the block state changed.
async function registerDevice(): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;
  const code = localStorage.getItem(K_CODE) || "";
  if (!code) return false;
  const device = normDevice(await getDeviceId());
  try {
    const r = await licFetch("/functions/v1/register-device", { device, code });
    if (!r.ok) return false; // server trouble or bad code: never lock anyone out
    const j = await r.json();
    if (j && typeof j.token === "string" && j.token.length >= 32) localStorage.setItem(K_TOKEN, j.token);
    if (j && typeof j.blocked === "boolean") return applyFlag(j.blocked, typeof j.expired === "boolean" ? j.expired : undefined, j);
  } catch { /* offline or slow */ }
  return false;
}

// Returns true if state changed (block/unblock). Needs the device token; fails open on any error.
export async function remoteCheck(): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;
  if (!localStorage.getItem(K_CODE)) return false;
  const token = localStorage.getItem(K_TOKEN) || "";
  if (!token) return registerDevice();
  const device = normDevice(await getDeviceId());
  try {
    const r = await licFetch("/functions/v1/check-device", { device, token });
    if (r.status === 401) { localStorage.removeItem(K_TOKEN); return registerDevice(); }
    if (!r.ok) return false;
    const j = await r.json();
    if (!j || typeof j.blocked !== "boolean") return false;
    return applyFlag(j.blocked, typeof j.expired === "boolean" ? j.expired : undefined, j);
  } catch { /* offline or slow: keep working */ }
  return false;
}
