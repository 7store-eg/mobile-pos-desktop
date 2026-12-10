// ===== Device sync (background, never blocks the UI) =====
// Local data is the source of truth for the screens. Sync runs on a timer, on
// reconnect, and shortly after each write. Nothing on a screen ever awaits the network.
import { get, set } from "idb-keyval";
import { cacheTable, getCachedTable, getCachedSettings, cacheSettings, setTableHook, setSettingsHook } from "./offlineDb";

const SYNC_URL = "https://tjgoofdlwihkqgyfwuvx.supabase.co";
const SYNC_KEY = "sb_publishable_MsgCrTZ4z5QdjA0rw9BOvg_IlZiGL8K";

const K_DEVICE = "pos:sync:device";
const K_PENDING = "pos:sync:pending";
const K_MOVES = "pos:sync:moves";
const K_CURSOR = "pos:sync:cursor";
const K_APPLIED = "pos:sync:applied";
const K_STATE = "pos:sync:state";

export type Device = { id: string; token: string; shopId: string; prefix: string; shopName?: string; kind?: string };
type Pending = { products: Record<string, string>; invoices: Record<string, string>; returns: Record<string, string>; settings: string | null };

const emptyPending = (): Pending => ({ products: {}, invoices: {}, returns: {}, settings: null });

let applyingRemote = false;
let syncing = false;
let lastError: string | null = null;
let lastOk: string | null = null;
let listeners: Array<() => void> = [];
let timer: any = null;

export function onSyncChange(fn: () => void) {
  listeners.push(fn);
  return () => { listeners = listeners.filter(f => f !== fn); };
}
function emit() { listeners.forEach(f => { try { f(); } catch {} }); }

export function syncState() {
  return { syncing, lastError, lastOk, paired: !!deviceCache };
}
let deviceCache: Device | null = null;

export async function getDevice(): Promise<Device | null> {
  if (deviceCache) return deviceCache;
  deviceCache = (await get(K_DEVICE)) || null;
  return deviceCache;
}

const nowIso = () => new Date().toISOString();
function randHex(n: number) {
  const b = new Uint8Array(n);
  if (typeof crypto !== "undefined" && (crypto as any).getRandomValues) (crypto as any).getRandomValues(b);
  else for (let i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256);
  return Array.from(b).map(x => x.toString(16).padStart(2, "0")).join("");
}
export function newDeviceId() { return "dev_" + randHex(9); }
function newToken() { return randHex(24); }

async function rpc(fn: string, body: any): Promise<any> {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const t = setTimeout(() => ctrl && ctrl.abort(), 12000);
  try {
    const r = await fetch(`${SYNC_URL}/rest/v1/rpc/${fn}`, {
      method: "POST",
      signal: ctrl ? ctrl.signal : undefined,
      headers: { apikey: SYNC_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await r.text();
    let j: any = null;
    try { j = text ? JSON.parse(text) : null; } catch { j = { message: text }; }
    if (!r.ok) throw new Error(j?.message || `sync ${fn} failed (${r.status})`);
    return j;
  } finally { clearTimeout(t); }
}

// ---------- pending tracking ----------
async function readPending(): Promise<Pending> { return (await get(K_PENDING)) || emptyPending(); }
async function writePending(p: Pending) { await set(K_PENDING, p); }

export async function pendingCount() {
  const p = await readPending();
  const moves = (await get(K_MOVES)) || [];
  return Object.keys(p.products).length + Object.keys(p.invoices).length +
    Object.keys(p.returns).length + (p.settings ? 1 : 0) + moves.length;
}

async function markPending(table: "products" | "invoices" | "returns", id: string, updatedAt: string) {
  const p = await readPending();
  const cur = p[table][id];
  if (!cur || cur < updatedAt) p[table][id] = updatedAt;
  await writePending(p);
  scheduleSync();
}

// ---------- stock moves ----------
export async function addMove(m: { product_id: string; variant_id?: string | null; delta: number; reason: string; ref_id?: string | null }) {
  if (!m.delta) return;
  const moves: any[] = (await get(K_MOVES)) || [];
  const row = {
    id: "mv_" + randHex(10),
    product_id: m.product_id,
    variant_id: m.variant_id || null,
    delta: Number(m.delta),
    reason: m.reason || "",
    ref_id: m.ref_id || null,
    created_at: nowIso(),
  };
  moves.push(row);
  await set(K_MOVES, moves);
  // its own move must never be re-applied when it comes back from the server
  const applied: string[] = (await get(K_APPLIED)) || [];
  applied.push(row.id);
  await set(K_APPLIED, applied.slice(-4000));
  scheduleSync();
}

// Generic tracker for invoices / returns: any row whose updated_at moved becomes pending.
async function trackRows(table: "invoices" | "returns", prev: any[], next: any[]) {
  const prevById = new Map((prev || []).map((r: any) => [r.id, r]));
  const pend = await readPending();
  let touched = false;
  for (const row of next || []) {
    const old: any = prevById.get(row.id);
    const stamp = row.updated_at || nowIso();
    if (!old) { pend[table][row.id] = stamp; touched = true; continue; }
    if (String(old.updated_at || "") !== String(stamp) || !!old.deleted_at !== !!row.deleted_at) {
      pend[table][row.id] = stamp; touched = true;
    }
  }
  if (touched) { await writePending(pend); scheduleSync(); }
}

// Called by offlineDb.cacheTable for every products write.
export async function trackProductChanges(prev: any[], next: any[]) {
  const prevById = new Map((prev || []).map((r: any) => [r.id, r]));
  const pend = await readPending();
  let touched = false;
  for (const row of next || []) {
    const old: any = prevById.get(row.id);
    const updatedAt = row.updated_at || nowIso();
    if (!old) {
      // brand new product: its current stock becomes the opening move
      const s = Number(row.stock || 0);
      if (s) await addMove({ product_id: row.id, delta: s, reason: "initial", ref_id: row.id });
      for (const v of row.variants || []) {
        const vs = Number(v.stock || 0);
        if (vs) await addMove({ product_id: row.id, variant_id: v.id, delta: vs, reason: "initial", ref_id: row.id });
      }
      pend.products[row.id] = updatedAt; touched = true;
      continue;
    }
    if (!row.has_variants) {
      const d = Number(row.stock || 0) - Number(old.stock || 0);
      if (d) await addMove({ product_id: row.id, delta: d, reason: "edit", ref_id: row.id });
    } else {
      const oldV = new Map((old.variants || []).map((v: any) => [v.id, v]));
      for (const v of row.variants || []) {
        const ov: any = oldV.get(v.id);
        const d = Number(v.stock || 0) - Number(ov?.stock || 0);
        if (d) await addMove({ product_id: row.id, variant_id: v.id, delta: d, reason: ov ? "edit" : "initial", ref_id: row.id });
      }
    }
    const a = JSON.stringify({ ...row, stock: 0, variants: undefined, updated_at: 0 });
    const b = JSON.stringify({ ...old, stock: 0, variants: undefined, updated_at: 0 });
    if (a !== b) { pend.products[row.id] = updatedAt; touched = true; }
  }
  if (touched) { await writePending(pend); scheduleSync(); }
}

// ---------- push / pull ----------
function stripStock(row: any) {
  const out: any = { ...row };
  delete out.stock;
  if (Array.isArray(out.variants)) out.variants = out.variants.map((v: any) => { const c = { ...v }; delete c.stock; return c; });
  return out;
}

async function push(dev: Device) {
  const p = await readPending();
  const moves: any[] = (await get(K_MOVES)) || [];
  const prodIds = Object.keys(p.products);
  const invIds = Object.keys(p.invoices);
  const retIds = Object.keys(p.returns);
  if (!prodIds.length && !invIds.length && !retIds.length && !p.settings && !moves.length) return;

  const products = (await getCachedTable<any>("products")).filter(r => prodIds.includes(r.id));
  const invoicesAll = await getCachedTable<any>("invoices");
  const invoiceItems = await getCachedTable<any>("invoice_items");
  const returnsAll = await getCachedTable<any>("returns");
  const returnItems = await getCachedTable<any>("return_items");

  const invoices = invoicesAll.filter(r => invIds.includes(r.id)).map(r => ({
    ...r, items: invoiceItems.filter((it: any) => it.invoice_id === r.id),
  }));
  const returns = returnsAll.filter(r => retIds.includes(r.id)).map(r => ({
    ...r, items: returnItems.filter((it: any) => it.return_id === r.id),
  }));

  let settings: any = null;
  if (p.settings) {
    const s = await getCachedSettings();
    if (s) { const c = { ...s }; delete c.local_invoice_counter; delete c.local_return_counter; settings = { updated_at: s.updated_at || p.settings, data: c }; }
  }

  const sent = {
    products: products.map(r => ({ id: r.id, updated_at: r.updated_at || nowIso(), deleted_at: r.deleted_at || null, data: stripStock(r) })),
    invoices: invoices.map(r => ({ id: r.id, updated_at: r.updated_at || nowIso(), deleted_at: r.deleted_at || null, data: r })),
    returns: returns.map(r => ({ id: r.id, updated_at: r.updated_at || nowIso(), deleted_at: r.deleted_at || null, data: r })),
    settings,
    moves,
  };

  await rpc("pos_push", { p_shop: dev.shopId, p_device: dev.id, p_token: dev.token, p_rows: sent });

  // clear only what we actually sent (a write during the request stays pending)
  const after = await readPending();
  for (const id of prodIds) if (after.products[id] === p.products[id]) delete after.products[id];
  for (const id of invIds) if (after.invoices[id] === p.invoices[id]) delete after.invoices[id];
  for (const id of retIds) if (after.returns[id] === p.returns[id]) delete after.returns[id];
  if (after.settings === p.settings) after.settings = null;
  await writePending(after);
  const leftMoves = ((await get(K_MOVES)) || []).filter((m: any) => !moves.some((s: any) => s.id === m.id));
  await set(K_MOVES, leftMoves);
}

async function applyMove(dev: Device, mv: any) {
  const products = await getCachedTable<any>("products");
  const idx = products.findIndex((p: any) => p.id === mv.product_id);
  if (idx < 0) return;
  const p = { ...products[idx] };
  if (mv.variant_id && Array.isArray(p.variants)) {
    p.variants = p.variants.map((v: any) => v.id === mv.variant_id ? { ...v, stock: Math.max(0, Number(v.stock || 0) + Number(mv.delta)) } : v);
    p.stock = p.variants.reduce((s: number, v: any) => s + Number(v.stock || 0), 0);
  } else {
    p.stock = Math.max(0, Number(p.stock || 0) + Number(mv.delta));
  }
  products[idx] = p;
  applyingRemote = true;
  try { await cacheTable("products", products); } finally { applyingRemote = false; }
}

async function applyRemote(res: any, dev: Device) {
  const applied: string[] = (await get(K_APPLIED)) || [];
  const appliedSet = new Set(applied);

  // products first, then their moves
  if (res.products?.length) {
    const local = await getCachedTable<any>("products");
    const byId = new Map(local.map((r: any) => [r.id, r]));
    for (const r of res.products) {
      const cur: any = byId.get(r.id);
      if (cur && String(cur.updated_at || "") >= String(r.updated_at || "")) continue;
      const remoteStock = r.data?.stock;
      const row: any = { ...r.data, id: r.id, updated_at: r.updated_at, deleted_at: r.deleted_at || null };
      if (cur) {
        row.stock = cur.stock;                      // stock comes from moves, not from the row
        row.variants = (row.variants || []).map((v: any) => {
          const lv = (cur.variants || []).find((x: any) => x.id === v.id);
          return { ...v, stock: lv ? lv.stock : 0 };
        });
      } else {
        row.stock = 0;
        if (Array.isArray(row.variants)) row.variants = row.variants.map((v: any) => ({ ...v, stock: 0 }));
      }
      byId.set(r.id, row);
    }
    applyingRemote = true;
    try { await cacheTable("products", Array.from(byId.values())); } finally { applyingRemote = false; }
  }

  if (res.moves?.length) {
    for (const mv of res.moves) {
      if (appliedSet.has(mv.id)) continue;
      await applyMove(dev, mv);
      appliedSet.add(mv.id);
      applied.push(mv.id);
    }
    await set(K_APPLIED, applied.slice(-4000));
  }

  if (res.invoices?.length) {
    const local = await getCachedTable<any>("invoices");
    const items = await getCachedTable<any>("invoice_items");
    const byId = new Map(local.map((r: any) => [r.id, r]));
    let itemsChanged = false;
    for (const r of res.invoices) {
      const cur: any = byId.get(r.id);
      if (cur && String(cur.updated_at || "") >= String(r.updated_at || "")) continue;
      const { items: rowItems, ...inv } = r.data || {};
      byId.set(r.id, { ...inv, id: r.id, updated_at: r.updated_at, deleted_at: r.deleted_at || null });
      if (Array.isArray(rowItems)) {
        for (const it of rowItems) {
          const i = items.findIndex((x: any) => x.id === it.id);
          if (i >= 0) items[i] = it; else items.push(it);
        }
        itemsChanged = true;
      }
    }
    applyingRemote = true;
    try {
      await cacheTable("invoices", Array.from(byId.values()));
      if (itemsChanged) await cacheTable("invoice_items", items);
    } finally { applyingRemote = false; }
  }

  if (res.returns?.length) {
    const local = await getCachedTable<any>("returns");
    const items = await getCachedTable<any>("return_items");
    const byId = new Map(local.map((r: any) => [r.id, r]));
    let itemsChanged = false;
    for (const r of res.returns) {
      const cur: any = byId.get(r.id);
      if (cur && String(cur.updated_at || "") >= String(r.updated_at || "")) continue;
      const { items: rowItems, ...ret } = r.data || {};
      byId.set(r.id, { ...ret, id: r.id, updated_at: r.updated_at, deleted_at: r.deleted_at || null });
      if (Array.isArray(rowItems)) {
        for (const it of rowItems) {
          const i = items.findIndex((x: any) => x.id === it.id);
          if (i >= 0) items[i] = it; else items.push(it);
        }
        itemsChanged = true;
      }
    }
    applyingRemote = true;
    try {
      await cacheTable("returns", Array.from(byId.values()));
      if (itemsChanged) await cacheTable("return_items", items);
    } finally { applyingRemote = false; }
  }

  if (res.settings?.data) {
    const cur: any = await getCachedSettings();
    if (!cur || String(cur.updated_at || "") < String(res.settings.updated_at || "")) {
      applyingRemote = true;
      try {
        await cacheSettings({
          ...res.settings.data,
          local_invoice_counter: cur?.local_invoice_counter,
          updated_at: res.settings.updated_at,
        });
      } finally { applyingRemote = false; }
    }
  }

  await set(K_CURSOR, res.server_time);
}

export async function syncOnce(force = false) {
  const dev = await getDevice();
  if (!dev) return { ok: false, reason: "not_paired" as const };
  if (typeof navigator !== "undefined" && !navigator.onLine) return { ok: false, reason: "offline" as const };
  if (syncing && !force) return { ok: false, reason: "busy" as const };
  syncing = true; emit();
  try {
    await push(dev);
    const cursor = (await get(K_CURSOR)) || "1970-01-01T00:00:00Z";
    const since = new Date(new Date(cursor).getTime() - 2000).toISOString();
    const res = await rpc("pos_pull", { p_shop: dev.shopId, p_device: dev.id, p_token: dev.token, p_since: since, p_limit: 500 });
    const hadRemote = !!((res?.products?.length) || (res?.invoices?.length) || (res?.returns?.length) || (res?.moves?.length) || res?.settings);
    await applyRemote(res, dev);
    if (hadRemote) { try { window.dispatchEvent(new CustomEvent("pos:synced")); } catch {} }
    await pushRepairs(dev);
    await pullRepairs(dev);
    await pushDeals(dev);
    await pullDeals(dev);
    lastOk = nowIso(); lastError = null;
    await set(K_STATE, { lastOk, lastError });
    return { ok: true as const };
  } catch (e: any) {
    lastError = e?.message || "sync failed";
    await set(K_STATE, { lastOk, lastError });
    return { ok: false as const, reason: "error" as const, message: lastError };
  } finally {
    syncing = false; emit();
  }
}

// ---------- repair tickets: own channel, own cursor ----------
const K_REPAIRS_PEND = "pos:sync:repairsPending";
const K_REPAIRS_CURSOR = "pos:sync:repairsCursor";

async function trackRepairs(prev: any[], next: any[]) {
  const prevById = new Map((prev || []).map((r: any) => [r.id, r]));
  const pend: Record<string, string> = (await get(K_REPAIRS_PEND)) || {};
  let touched = false;
  for (const row of next || []) {
    const old: any = prevById.get(row.id);
    const stamp = row.updated_at || nowIso();
    if (!old || String(old.updated_at || "") !== String(stamp) || !!old.deleted_at !== !!row.deleted_at) {
      pend[row.id] = stamp; touched = true;
    }
  }
  if (touched) { await set(K_REPAIRS_PEND, pend); scheduleSync(); }
}

async function pushRepairs(dev: Device) {
  const pend: Record<string, string> = (await get(K_REPAIRS_PEND)) || {};
  const ids = Object.keys(pend);
  if (!ids.length) return;
  const rows = (await getCachedTable<any>("repairs")).filter((r: any) => ids.includes(r.id));
  if (rows.length) {
    await rpc("pos_repairs_push", {
      p_shop: dev.shopId, p_device: dev.id, p_token: dev.token,
      p_rows: rows.map((r: any) => ({ id: r.id, updated_at: r.updated_at || nowIso(), deleted_at: r.deleted_at || null, data: r })),
    });
  }
  const after: Record<string, string> = (await get(K_REPAIRS_PEND)) || {};
  for (const id of ids) if (after[id] === pend[id]) delete after[id];
  await set(K_REPAIRS_PEND, after);
}

async function pullRepairs(dev: Device) {
  const cursor = (await get(K_REPAIRS_CURSOR)) || "1970-01-01T00:00:00Z";
  const since = new Date(new Date(cursor).getTime() - 2000).toISOString();
  const res = await rpc("pos_repairs_pull", { p_shop: dev.shopId, p_device: dev.id, p_token: dev.token, p_since: since, p_limit: 500 });
  const rows = res?.repairs || [];
  if (rows.length) {
    const local = await getCachedTable<any>("repairs");
    const byId = new Map(local.map((r: any) => [r.id, r]));
    for (const r of rows) {
      const cur: any = byId.get(r.id);
      if (cur && String(cur.updated_at || "") >= String(r.updated_at || "")) continue;
      byId.set(r.id, { ...(r.data || {}), id: r.id, updated_at: r.updated_at, deleted_at: r.deleted_at || null });
    }
    applyingRemote = true;
    try { await cacheTable("repairs", Array.from(byId.values())); } finally { applyingRemote = false; }
  }
  if (res?.server_time) await set(K_REPAIRS_CURSOR, res.server_time);
}

// ---------- device deals (buy / trade-in): own channel ----------
const K_DEALS_PEND = "pos:sync:dealsPending";
const K_DEALS_CURSOR = "pos:sync:dealsCursor";

async function trackDeals(prev: any[], next: any[]) {
  const prevById = new Map((prev || []).map((r: any) => [r.id, r]));
  const pend: Record<string, string> = (await get(K_DEALS_PEND)) || {};
  let touched = false;
  for (const row of next || []) {
    const old: any = prevById.get(row.id);
    const stamp = row.updated_at || nowIso();
    if (!old || String(old.updated_at || "") !== String(stamp) || !!old.deleted_at !== !!row.deleted_at) { pend[row.id] = stamp; touched = true; }
  }
  if (touched) { await set(K_DEALS_PEND, pend); scheduleSync(); }
}

async function pushDeals(dev: Device) {
  const pend: Record<string, string> = (await get(K_DEALS_PEND)) || {};
  const ids = Object.keys(pend);
  if (!ids.length) return;
  const rows = (await getCachedTable<any>("deals")).filter((r: any) => ids.includes(r.id));
  if (rows.length) {
    await rpc("pos_deals_push", { p_shop: dev.shopId, p_device: dev.id, p_token: dev.token,
      p_rows: rows.map((r: any) => ({ id: r.id, updated_at: r.updated_at || nowIso(), deleted_at: r.deleted_at || null, data: r })) });
  }
  const after: Record<string, string> = (await get(K_DEALS_PEND)) || {};
  for (const id of ids) if (after[id] === pend[id]) delete after[id];
  await set(K_DEALS_PEND, after);
}

async function pullDeals(dev: Device) {
  const cursor = (await get(K_DEALS_CURSOR)) || "1970-01-01T00:00:00Z";
  const since = new Date(new Date(cursor).getTime() - 2000).toISOString();
  const res = await rpc("pos_deals_pull", { p_shop: dev.shopId, p_device: dev.id, p_token: dev.token, p_since: since, p_limit: 500 });
  const rows = res?.deals || [];
  if (rows.length) {
    const local = await getCachedTable<any>("deals");
    const byId = new Map(local.map((r: any) => [r.id, r]));
    for (const r of rows) {
      const cur: any = byId.get(r.id);
      if (cur && String(cur.updated_at || "") >= String(r.updated_at || "")) continue;
      byId.set(r.id, { ...(r.data || {}), id: r.id, updated_at: r.updated_at, deleted_at: r.deleted_at || null });
    }
    applyingRemote = true;
    try { await cacheTable("deals", Array.from(byId.values())); } finally { applyingRemote = false; }
  }
  if (res?.server_time) await set(K_DEALS_CURSOR, res.server_time);
}

let scheduled: any = null;
export function scheduleSync(delay = 1500) {
  if (scheduled) clearTimeout(scheduled);
  scheduled = setTimeout(() => { scheduled = null; syncOnce().catch(() => {}); }, delay);
}

let hooksOn = false;
export function registerHooks() {
  if (hooksOn) return;
  hooksOn = true;
  setTableHook((name, prev, next) => {
    if (applyingRemote) return;
    if (name === "products") { trackProductChanges(prev, next).catch(() => {}); return; }
    if (name === "invoices") { trackRows("invoices", prev, next).catch(() => {}); return; }
    if (name === "returns") { trackRows("returns", prev, next).catch(() => {}); return; }
    if (name === "repairs") { trackRepairs(prev, next).catch(() => {}); return; }
    if (name === "deals") { trackDeals(prev, next).catch(() => {}); return; }
  });
  setSettingsHook((prev, next) => {
    if (applyingRemote) return;
    const stamp = next?.updated_at || nowIso();
    if (!prev || String(prev.updated_at || "") !== String(stamp)) {
      readPending().then(p => { p.settings = stamp; return writePending(p); }).then(() => scheduleSync()).catch(() => {});
    }
  });
}

export function startSyncLoop() {
  if (timer) return;
  const tick = () => { syncOnce().catch(() => {}); };
  timer = setInterval(tick, 10000);
  if (typeof window !== "undefined") {
    window.addEventListener("online", () => scheduleSync(500));
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") scheduleSync(300); });
  }
  setTimeout(tick, 2500);
}
export function stopSyncLoop() { if (timer) clearInterval(timer); timer = null; }

// ---------- pairing ----------
export async function startPairing(shopName: string, kind: string, prefix: string) {
  const id = newDeviceId();
  const token = newToken();
  const res = await rpc("pos_pair_start", { p_device: id, p_token: token, p_shop_name: shopName, p_kind: kind, p_prefix: prefix });
  const dev: Device = { id, token, shopId: res.shop_id, prefix, shopName, kind };
  await set(K_DEVICE, dev);
  deviceCache = dev;
  try { localStorage.setItem("pos.device.prefix", prefix); } catch {}
  await seedBaseline();
  scheduleSync(300);
  return { code: res.code as string, expiresIn: Number(res.expires_in || 900), device: dev };
}

export async function joinWithCode(code: string, deviceName: string, prefix: string) {
  const id = newDeviceId();
  const token = newToken();
  const res = await rpc("pos_pair_join", { p_code: code.trim().toUpperCase(), p_device: id, p_token: token, p_device_name: deviceName, p_prefix: prefix });
  const dev: Device = { id, token, shopId: res.shop_id, prefix, shopName: res.shop_name, kind: res.kind };
  await set(K_DEVICE, dev);
  deviceCache = dev;
  try { localStorage.setItem("pos.device.prefix", prefix); } catch {}
  await seedBaseline();
  scheduleSync(300);
  return dev;
}

// Every product that already exists on this device becomes an opening move so the
// other device ends up with the same numbers.
async function seedBaseline() {
  const products = await getCachedTable<any>("products");
  await set(K_MOVES, []);
  for (const p of products) {
    if (p.has_variants && Array.isArray(p.variants)) {
      for (const v of p.variants) await addMove({ product_id: p.id, variant_id: v.id, delta: Number(v.stock || 0), reason: "baseline", ref_id: p.id });
    } else {
      await addMove({ product_id: p.id, delta: Number(p.stock || 0), reason: "baseline", ref_id: p.id });
    }
  }
  const pend = await readPending();
  for (const p of products) pend.products[p.id] = p.updated_at || nowIso();
  await writePending(pend);
}

export async function unpair() {
  try { localStorage.removeItem("pos.device.prefix"); } catch {}
  await set(K_DEVICE, null);
  await set(K_CURSOR, null);
  await set(K_APPLIED, []);
  await set(K_MOVES, []);
  await set(K_PENDING, emptyPending());
  deviceCache = null;
  emit();
}

export function devicePrefix(dev: Device | null) { return dev?.prefix || ""; }

// a write must be tracked even before the loop starts
try { registerHooks(); } catch {}
