import { del, get, keys, set } from "idb-keyval";
import { saveFile } from "./saveFile";

const PREFIX = "pos:";
const COUNTER_KEY = `${PREFIX}invoiceCounter`;
const RETURN_COUNTER_KEY = `${PREFIX}returnCounter`;

const nowIso = () => new Date().toISOString();
export const localId = (prefix = "local") => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
// VITE_LOCAL_ONLY (PC build): never talk to the cloud database, data stays in this browser.
export const LOCAL_ONLY = !!(import.meta as any).env?.VITE_LOCAL_ONLY;
export const isOnline = () => typeof navigator === "undefined" ? false : navigator.onLine;

async function read<T>(name: string, fallback: T): Promise<T> {
  return (await get(`${PREFIX}${name}`)) ?? fallback;
}
async function write<T>(name: string, value: T) { await set(`${PREFIX}${name}`, value); }

type TableHook = (name: string, prev: any[], next: any[]) => void;
type SettingsHook = (prev: any, next: any) => void;
let tableHook: TableHook | null = null;
let settingsHook: SettingsHook | null = null;
// The sync layer registers here; offlineDb itself never imports it (no cycles).
export function setTableHook(fn: TableHook | null) { tableHook = fn; }
export function setSettingsHook(fn: SettingsHook | null) { settingsHook = fn; }
export async function cacheTable<T>(name: string, rows: T[]) {
  const prev = await read<T[]>(name, []);
  await write(name, rows);
  if (tableHook) { try { tableHook(name, prev as any[], rows as any[]); } catch {} }
}
export async function getCachedTable<T = any>(name: string): Promise<T[]> { return read<T[]>(name, []); }
export async function cacheSettings(row: any) {
  if (row) {
    const prev = await read<any>("store_settings", null);
    await write("store_settings", row);
    if (row.app_password) localStorage.setItem("pos.cachedPw", row.app_password);
    if (settingsHook) { try { settingsHook(prev, row); } catch {} }
  }
}
export async function getCachedSettings() { return read<any | null>("store_settings", null); }

// Always fetch from cache only (offline-first)
export async function fetchWithCache<T = any>(name: string, fetcher: () => Promise<T[]>): Promise<T[]> {
  const cached = await getCachedTable<T>(name);
  // Try to fetch from server in background if online
  if (isOnline()) {
    fetcher().then(rows => { if (rows?.length) cacheTable(name, rows); }).catch(() => {});
  }
  return cached;
}

export async function fetchSettingsWithCache(fetcher: () => Promise<any | null>) {
  const cached = await getCachedSettings();
  if (isOnline()) {
    fetcher().then(row => { if (row) cacheSettings(row); }).catch(() => {});
  }
  return cached;
}

export async function pendingSyncCount() { return (await read<any[]>("syncQueue", [])).length; }

async function enqueue(type: string, payload: any) {
  if (!isOnline()) return; // only queue if we might sync later
  const queue = await read<any[]>("syncQueue", []);
  queue.push({ id: localId("op"), type, payload, createdAt: nowIso() });
  await write("syncQueue", queue);
}

export function devicePrefix() {
  try { return localStorage.getItem("pos.device.prefix") || ""; } catch { return ""; }
}
export function invoiceRef(inv: any) {
  if (!inv) return "";
  const p = inv.device_prefix || "";
  return p ? `${p}-${inv.invoice_number}` : String(inv.invoice_number ?? "");
}

export async function nextInvoiceNumber() {
  const settings = await getCachedSettings();
  const current = Number(await get(COUNTER_KEY) || settings?.local_invoice_counter || 1);
  await set(COUNTER_KEY, current + 1);
  if (settings) await cacheSettings({ ...settings, local_invoice_counter: current + 1 });
  return current;
}

async function nextReturnNumber() {
  const current = Number(await get(RETURN_COUNTER_KEY) || 1);
  await set(RETURN_COUNTER_KEY, current + 1);
  return current;
}

function withoutDeleted<T extends { deleted_at?: string | null }>(rows: T[]) {
  return rows.filter(row => !row.deleted_at);
}

async function upsertCached(name: string, row: any) {
  const rows = await getCachedTable<any>(name);
  const id = row.id;
  const next = rows.some(r => r.id === id) ? rows.map(r => r.id === id ? { ...r, ...row } : r) : [row, ...rows];
  await cacheTable(name, next);
}

// ===== READ APIs =====
export async function getProducts() {
  return withoutDeleted(await getCachedTable<any>("products"));
}

export async function getInvoices() {
  const cached = await getCachedTable<any>("invoices");
  return withoutDeleted(cached).sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export async function getInvoiceItemsAll() {
  return getCachedTable<any>("invoice_items");
}

export async function getReturns() {
  const cached = await getCachedTable<any>("returns");
  return withoutDeleted(cached).sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export async function getReturnItemsAll() {
  return getCachedTable<any>("return_items");
}

export async function getInvoiceBundle(id: string) {
  const cachedInvoices = await getCachedTable<any>("invoices");
  const cachedItems = await getCachedTable<any>("invoice_items");
  return {
    inv: cachedInvoices.find(i => i.id === id && !i.deleted_at),
    items: cachedItems.filter(it => it.invoice_id === id)
  };
}

export async function getCustomers() {
  const invoices = await getInvoices();
  const map = new Map<string, { name: string; phone: string | null }>();
  invoices.forEach((r: any) => {
    if (r.customer_name && !map.has(r.customer_name))
      map.set(r.customer_name, { name: r.customer_name, phone: r.customer_phone });
  });
  return Array.from(map.values());
}

// ===== Shared category / unit helpers (used by Products page + Suppliers page) =====
const PHONE_CATS = ["موبايلات", "تابلت", "جرابات", "اسكرين", "شواحن", "بطاريات", "سماعات", "باور بانك", "حوامل", "أخرى"];
export async function getCategories() {
  const c = await getCachedTable<string>("categories");
  if (c.length === 0 && !localStorage.getItem("pos.seedCats")) { localStorage.setItem("pos.seedCats", "1"); await cacheTable("categories", PHONE_CATS); return PHONE_CATS; }
  // migration: bring older installs up to the accessory list (keeps anything the owner added)
  if (c.length && !localStorage.getItem("pos.seedCats2")) {
    localStorage.setItem("pos.seedCats2", "1");
    const renamed = c.map(x => (x === "حماية شاشة" ? "اسكرين" : x === "كفرات" ? "جرابات" : x));
    const merged = [...renamed];
    for (const d of PHONE_CATS) if (!merged.includes(d)) merged.push(d);
    await cacheTable("categories", merged);
    const products = await getCachedTable<any>("products");
    await cacheTable("products", products.map((p: any) => {
      const cat = p.category === "حماية شاشة" ? "اسكرين" : p.category === "كفرات" ? "جرابات" : p.category;
      return cat === p.category ? p : { ...p, category: cat };
    }));
    return merged;
  }
  return c;
}
export async function addCategory(cat: string) {
  const saved = await getCachedTable<string>("categories");
  if (!saved.includes(cat)) await cacheTable("categories", [...saved, cat]);
}
export async function renameCategory(oldName: string, newName: string) {
  const saved = await getCachedTable<string>("categories");
  await cacheTable("categories", saved.map(c => (c === oldName ? newName : c)));
  const products = await getCachedTable<any>("products");
  await cacheTable("products", products.map((p: any) => (p.category === oldName ? { ...p, category: newName } : p)));
}
export async function deleteCategoryCascade(name: string) {
  const saved = await getCachedTable<string>("categories");
  await cacheTable("categories", saved.filter(c => c !== name));
  const products = await getCachedTable<any>("products");
  await cacheTable("products", products.map((p: any) => (p.category === name ? { ...p, category: null } : p)));
}

export async function getUnits() {
  const u = await getCachedTable<string>("units");
  if (u.length === 0 && !localStorage.getItem("pos.seedUnits")) { localStorage.setItem("pos.seedUnits", "1"); await cacheTable("units", ["قطعة", "كرتونة", "علبة"]); return ["قطعة", "كرتونة", "علبة"]; }
  return u;
}
export async function addUnit(u: string) {
  const saved = await getCachedTable<string>("units");
  if (!saved.includes(u)) await cacheTable("units", [...saved, u]);
}
export async function renameUnit(oldName: string, newName: string) {
  const saved = await getCachedTable<string>("units");
  await cacheTable("units", saved.map(u => (u === oldName ? newName : u)));
  const products = await getCachedTable<any>("products");
  await cacheTable("products", products.map((p: any) => (p.unit === oldName ? { ...p, unit: newName } : p)));
}
export async function deleteUnitCascade(name: string) {
  const saved = await getCachedTable<string>("units");
  await cacheTable("units", saved.filter(u => u !== name));
  const products = await getCachedTable<any>("products");
  await cacheTable("products", products.map((p: any) => (p.unit === name ? { ...p, unit: null } : p)));
}

// ===== Clothing-shop variants (مقاس / لون) =====
export const variantLabel = (v: { size?: string; color?: string }) =>
  [v.size, v.color].filter(Boolean).join(" - ");
export const genBarcode = () =>
  "2" + String(Date.now()).slice(-8) + String(Math.floor(Math.random() * 1000)).padStart(3, "0");
export const sumVariantsStock = (variants: any[]) =>
  (variants || []).reduce((s, v) => s + Number(v.stock || 0), 0);

// يزوّد/ينقّص المخزون (sign = +1 أو -1) ويراعي المقاس واللون لو الصنف له variants.
// بيتعرف على الـ variant من variant_id (فواتير البيع) أو من variant {size,color} (فواتير الشراء).
export function applyStockDelta(products: any[], items: any[], sign: 1 | -1) {
  return products.map((p: any) => {
    const its = items.filter((it: any) => it.product_id === p.id);
    if (its.length === 0) return p;
    if (p.has_variants && Array.isArray(p.variants)) {
      const variants = p.variants.map((v: any) => ({ ...v }));
      for (const it of its) {
        const idx = variants.findIndex((v: any) =>
          (it.variant_id && v.id === it.variant_id) ||
          (it.variant && (v.size || "") === (it.variant.size || "") && (v.color || "") === (it.variant.color || "")));
        if (idx >= 0) variants[idx].stock = Math.max(0, Number(variants[idx].stock) + sign * Number(it.quantity));
      }
      return { ...p, variants, stock: sumVariantsStock(variants), updated_at: nowIso() };
    }
    const delta = its.reduce((s: number, it: any) => s + Number(it.quantity), 0);
    return { ...p, stock: Math.max(0, Number(p.stock) + sign * delta), updated_at: nowIso() };
  });
}

// ===== WRITE APIs - instant local save =====
export async function saveProductOffline(form: any, editId?: string) {
  const id = editId || form.id || localId("prod");
  const payload = {
    ...form, id,
    local_id: form.local_id || localId("prodlocal"),
    updated_at: nowIso(),
    created_at: form.created_at || nowIso(),
    deleted_at: null
  };
  // Save to local cache IMMEDIATELY
  await upsertCached("products", payload);
  return payload;
}

export async function deleteProductOffline(id: string) {
  const products = await getCachedTable<any>("products");
  await cacheTable("products", products.map(p => p.id === id ? { ...p, deleted_at: nowIso() } : p));
}

export async function createInvoiceOffline(invoice: any, items: any[], products: any[]) {
  const id = localId("inv");
  const invoiceNumber = await nextInvoiceNumber();
  const inv = { ...invoice, id, local_id: id, invoice_number: invoiceNumber, device_prefix: devicePrefix() || null, created_at: nowIso(), updated_at: nowIso(), deleted_at: null };
  const invoiceItems = items.map(it => ({ ...it, id: localId("item"), invoice_id: id }));

  // Save locally IMMEDIATELY
  await upsertCached("invoices", inv);
  const allItems = await getCachedTable<any>("invoice_items");
  await cacheTable("invoice_items", [...invoiceItems, ...allItems]);

  // Update stock locally.
  // stock_delta lets a cart line consume a different amount of base stock than the displayed
  // quantity (e.g. selling "1 علبة كاملة" of a bulk product consumes bulk_package_qty units).
  // Falls back to quantity when not set, and sums ALL matching lines per product (a product can
  // appear more than once in the same sale, e.g. sold once "بالكيلو" and once "علبة كاملة").
  const nextProducts = products.map(p => {
    const sold = items.filter(it => it.product_id === p.id);
    if (sold.length === 0) return p;
    const delta = sold.reduce((s, it) => s + Number(it.stock_delta ?? it.quantity), 0);
    if (p.has_variants && Array.isArray(p.variants)) {
      const variants = p.variants.map((v: any) => {
        const q = sold.filter(it => it.variant_id === v.id).reduce((s, it) => s + Number(it.quantity), 0);
        return q ? { ...v, stock: Number(v.stock) - q } : v;
      });
      return { ...p, variants, stock: sumVariantsStock(variants), updated_at: nowIso() };
    }
    return { ...p, stock: Number(p.stock) - delta, updated_at: nowIso() };
  });
  await cacheTable("products", nextProducts);

  return inv;
}

export async function deleteInvoiceOffline(id: string) {
  const invoices = await getCachedTable<any>("invoices");
  await cacheTable("invoices", invoices.map(i => i.id === id ? { ...i, deleted_at: nowIso() } : i));
}

export async function createReturnOffline(returnRow: any, items: any[], products: any[]) {
  const id = localId("ret");
  const number = await nextReturnNumber();
  const ret = { ...returnRow, id, local_id: id, return_number: number, created_at: nowIso(), deleted_at: null };
  const retItems = items.map(it => ({ ...it, id: localId("ritem"), return_id: id }));

  await upsertCached("returns", ret);
  const allItems = await getCachedTable<any>("return_items");
  await cacheTable("return_items", [...retItems, ...allItems]);

  await cacheTable("products", applyStockDelta(products, items, 1));

  return ret;
}

export async function deleteReturnOffline(id: string) {
  const returns = await getCachedTable<any>("returns");
  const retItems = await getCachedTable<any>("return_items");
  const items = retItems.filter(it => it.return_id === id);
  if (items.length) {
    const products = await getCachedTable<any>("products");
    await cacheTable("products", applyStockDelta(products, items, -1));
  }
  await cacheTable("returns", returns.map(r => r.id === id ? { ...r, deleted_at: nowIso() } : r));
}

export async function updateSettingsOffline(payload: any) {
  const current = await getCachedSettings();
  const next = { ...(current || {}), ...payload, updated_at: nowIso() };
  await cacheSettings(next);
  return next;
}

export async function resetLocalData() {
  await cacheTable("invoices", []);
  await cacheTable("invoice_items", []);
  await cacheTable("returns", []);
  await cacheTable("return_items", []);
  await set(COUNTER_KEY, 1);
  await set(RETURN_COUNTER_KEY, 1);
}

export async function clearOfflineDatabase() {
  const all = await keys();
  await Promise.all(all.filter(k => String(k).startsWith(PREFIX)).map(k => del(k)));
}

// Backup
export async function downloadBackup() {
  const [products, invoices, invoice_items, returns, return_items, store_settings, customers, suppliers, purchases, purchase_items, payment_logs, supplier_payment_logs, employees, audit_log, damaged_goods, purchase_returns, purchase_return_items, categories, units] = await Promise.all([
    getCachedTable("products"), getCachedTable("invoices"), getCachedTable("invoice_items"),
    getCachedTable("returns"), getCachedTable("return_items"), getCachedSettings(),
    getCachedTable("customers"), getCachedTable("suppliers"), getCachedTable("purchases"),
    getCachedTable("purchase_items"), getCachedTable("payment_logs"), getCachedTable("supplier_payment_logs"),
    getCachedTable("employees"), getCachedTable("audit_log"), getCachedTable("damaged_goods"),
    getCachedTable("purchase_returns"), getCachedTable("purchase_return_items"),
    getCachedTable("categories"), getCachedTable("units"),
  ]);
  const bundle = {
    version: 7, exportedAt: nowIso(),
    data: {
      products, invoices, invoice_items, returns, return_items, store_settings,
      customers, suppliers, purchases, purchase_items, payment_logs, supplier_payment_logs,
      employees, audit_log, damaged_goods, purchase_returns, purchase_return_items, categories, units,
      invoiceCounter: Number(await get(COUNTER_KEY) || 1),
      returnCounter: Number(await get(RETURN_COUNTER_KEY) || 1),
      purchaseCounter: Number(await get("pos:purchaseCounter") || 1),
      purchaseReturnCounter: Number(await get("pos:purchaseReturnCounter") || 1),
    },
  };
  await saveFile(`pos-backup-${nowIso().slice(0,10)}.json`, JSON.stringify(bundle, null, 2), "application/json");
}

export async function restoreFromFile(file: File) {
  const text = await file.text();
  const bundle = JSON.parse(text);
  const d = bundle.data || bundle;
  await Promise.all([
    d.products && cacheTable("products", d.products),
    d.invoices && cacheTable("invoices", d.invoices),
    d.invoice_items && cacheTable("invoice_items", d.invoice_items),
    d.returns && cacheTable("returns", d.returns),
    d.return_items && cacheTable("return_items", d.return_items),
    d.customers && cacheTable("customers", d.customers),
    d.suppliers && cacheTable("suppliers", d.suppliers),
    d.purchases && cacheTable("purchases", d.purchases),
    d.purchase_items && cacheTable("purchase_items", d.purchase_items),
    d.payment_logs && cacheTable("payment_logs", d.payment_logs),
    d.supplier_payment_logs && cacheTable("supplier_payment_logs", d.supplier_payment_logs),
    d.employees && cacheTable("employees", d.employees),
    d.damaged_goods && cacheTable("damaged_goods", d.damaged_goods),
    d.purchase_returns && cacheTable("purchase_returns", d.purchase_returns),
    d.purchase_return_items && cacheTable("purchase_return_items", d.purchase_return_items),
    d.categories && cacheTable("categories", d.categories),
    d.units && cacheTable("units", d.units),
  ]);
  // Audit log is append-only: merge instead of overwrite so restoring an older
  // backup can never erase entries recorded after that backup was made.
  if (d.audit_log) {
    const current = await getCachedTable<any>("audit_log");
    const seen = new Set(current.map((l: any) => l.id));
    const merged = [...current, ...d.audit_log.filter((l: any) => !seen.has(l.id))];
    await cacheTable("audit_log", merged);
  }
  if (d.store_settings) await cacheSettings(d.store_settings);
  if (d.invoiceCounter) await set(COUNTER_KEY, d.invoiceCounter);
  if (d.returnCounter) await set(RETURN_COUNTER_KEY, d.returnCounter);
  if (d.purchaseCounter) await set("pos:purchaseCounter", d.purchaseCounter);
  if (d.purchaseReturnCounter) await set("pos:purchaseReturnCounter", d.purchaseReturnCounter);
}

export async function syncNow() { return { ok: true, pending: 0 }; }

// ===== AUTO-CUSTOMER MANAGEMENT =====
export async function autoSaveCustomer(name: string, phone?: string | null) {
  if (!name?.trim()) return;
  const customers = await getCachedTable<any>("customers");
  const exists = customers.find((c: any) =>
    c.name?.trim().toLowerCase() === name.trim().toLowerCase() ||
    (phone && c.phone && c.phone === phone)
  );
  if (!exists) {
    const newCust = {
      id: localId("cust"), name: name.trim(), phone: phone || null,
      address: null, payment_type: "cash", notes: null,
      created_at: nowIso(), updated_at: nowIso()
    };
    await cacheTable("customers", [newCust, ...customers]);
    return newCust;
  } else if (phone && !exists.phone) {
    const updated = customers.map((c: any) => c.id === exists.id ? { ...c, phone, updated_at: nowIso() } : c);
    await cacheTable("customers", updated);
  }
  return exists;
}

// Record a payment on an existing invoice + log it
export async function recordPayment(invoiceId: string, amount: number, note?: string) {
  const invoices = await getCachedTable<any>("invoices");
  const inv = invoices.find((i: any) => i.id === invoiceId);
  if (!inv) return null;
  const newPaid = Math.min(Number(inv.total), Number(inv.paid) + amount);
  const updated = invoices.map((i: any) => i.id === invoiceId ? { ...i, paid: newPaid, updated_at: nowIso() } : i);
  await cacheTable("invoices", updated);

  // Log the payment
  const logs = await getCachedTable<any>("payment_logs");
  const log = {
    id: localId("plog"),
    invoice_id: invoiceId,
    invoice_number: inv.invoice_number,
    customer_name: inv.customer_name,
    customer_phone: inv.customer_phone,
    amount,
    note: note || null,
    created_at: nowIso(),
  };
  await cacheTable("payment_logs", [log, ...logs]);

  return { ...inv, paid: newPaid };
}

export async function getPaymentLogs() {
  return getCachedTable<any>("payment_logs");
}

// Create a manual (historical) invoice for a customer
export async function createManualInvoice(invoice: any, items: any[]) {
  const id = localId("inv");
  const invoiceNumber = await nextInvoiceNumber();
  const inv = {
    ...invoice,
    id,
    local_id: id,
    invoice_number: invoiceNumber,
    device_prefix: devicePrefix() || null,
    status: "completed",
    deleted_at: null,
    updated_at: nowIso(),
    created_at: invoice.created_at || nowIso(),
    is_manual: true,
  };
  const invoiceItems = items.map(it => ({
    ...it,
    id: localId("item"),
    invoice_id: id,
  }));

  await upsertCached("invoices", inv);
  const allItems = await getCachedTable<any>("invoice_items");
  await cacheTable("invoice_items", [...invoiceItems, ...allItems]);

  // Auto-save customer
  if (inv.customer_name) {
    await autoSaveCustomer(inv.customer_name, inv.customer_phone);
  }

  return inv;
}

// ===== NEW: Update invoice fields =====
export async function updateInvoiceOffline(id: string, patch: any) {
  const invoices = await getCachedTable<any>("invoices");
  const updated = invoices.map((i: any) => i.id === id ? { ...i, ...patch, updated_at: nowIso() } : i);
  await cacheTable("invoices", updated);
}

// ===== NEW: Update invoice items (replace all items for invoice) =====
export async function updateInvoiceItems(invoiceId: string, newItems: any[]) {
  const allItems = await getCachedTable<any>("invoice_items");
  const others = allItems.filter((it: any) => it.invoice_id !== invoiceId);
  const items = newItems.map(it => ({ ...it, invoice_id: invoiceId, id: it.id || localId("item") }));
  await cacheTable("invoice_items", [...items, ...others]);
}

// ===== SUPPLIERS =====
export async function getSuppliers() { return getCachedTable<any>("suppliers"); }

export async function saveSupplier(form: any, editId?: string) {
  const rows = await getCachedTable<any>("suppliers");
  const id = editId || localId("supl");
  const now = nowIso();
  const existing = editId ? rows.find((r: any) => r.id === editId) : null;
  const row = { name: "", phone: "", address: "", notes: "", ...form, id, created_at: existing?.created_at || now, updated_at: now };
  const next = rows.some((r: any) => r.id === id) ? rows.map((r: any) => (r.id === id ? row : r)) : [row, ...rows];
  await cacheTable("suppliers", next);
  return row;
}

export async function deleteSupplier(id: string) {
  const rows = await getCachedTable<any>("suppliers");
  await cacheTable("suppliers", rows.filter((r: any) => r.id !== id));
}

export async function autoSaveSupplier(name: string, phone?: string | null) {
  if (!name?.trim()) return;
  const suppliers = await getCachedTable<any>("suppliers");
  const exists = suppliers.find((s: any) =>
    s.name?.trim().toLowerCase() === name.trim().toLowerCase() ||
    (phone && s.phone && s.phone === phone)
  );
  if (!exists) {
    const row = { id: localId("supl"), name: name.trim(), phone: phone || null, address: null, notes: null, created_at: nowIso(), updated_at: nowIso() };
    await cacheTable("suppliers", [row, ...suppliers]);
    return row;
  } else if (phone && !exists.phone) {
    await cacheTable("suppliers", suppliers.map((s: any) => s.id === exists.id ? { ...s, phone, updated_at: nowIso() } : s));
  }
  return exists;
}

// ===== PURCHASE INVOICES (from suppliers) =====
async function nextPurchaseNumber() {
  const current = Number(await get("pos:purchaseCounter") || 1);
  await set("pos:purchaseCounter", current + 1);
  return current;
}

export async function getPurchases() {
  const rows = await getCachedTable<any>("purchases");
  return withoutDeleted(rows).sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export async function getPurchaseItemsAll() { return getCachedTable<any>("purchase_items"); }

// Create a purchase invoice: increases stock, updates/creates supplier, records debt if unpaid
export async function createPurchaseInvoice(purchase: any, items: any[], products: any[]) {
  const id = localId("pur");
  const purchaseNumber = await nextPurchaseNumber();
  const now = nowIso();
  const pur = {
    ...purchase,
    id,
    purchase_number: purchaseNumber,
    status: "completed",
    deleted_at: null,
    created_at: purchase.created_at || now,
    updated_at: now,
  };
  const purchaseItems = items.map(it => ({ ...it, id: localId("pitem"), purchase_id: id }));

  await upsertCached("purchases", pur);
  const allItems = await getCachedTable<any>("purchase_items");
  await cacheTable("purchase_items", [...purchaseItems, ...allItems]);

  // Increase stock + update cost price for matched products.
  // stock_delta (set by the caller) lets a purchase line add a different amount of base stock
  // than the displayed quantity — e.g. buying "2 شكاير" of a bulk product adds 2 * bulk_package_qty
  // units to stock. Falls back to quantity when not set. Sums all matching lines per product.
  const nextProducts = products.map(p => {
    const bought = items.filter((it: any) => it.product_id === p.id);
    if (bought.length === 0) return p;
    const delta = bought.reduce((s: number, it: any) => s + Number(it.stock_delta ?? it.quantity), 0);
    const lastPriced = [...bought].reverse().find((it: any) => it.unit_price);
    // مقاس/لون: لو الصنف المشترى له مقاس أو لون، المخزون يتزود على الـ variant ده (ويتعمل لو مش موجود)
    if (bought.some((it: any) => it.variant)) {
      let variants = [...(p.variants || [])];
      for (const it of bought) {
        if (!it.variant) continue;
        const size = (it.variant.size || "").trim(), color = (it.variant.color || "").trim();
        const idx = variants.findIndex((v: any) => (v.size || "") === size && (v.color || "") === color);
        if (idx >= 0) variants[idx] = { ...variants[idx], stock: Number(variants[idx].stock) + Number(it.quantity) };
        else variants.push({ id: localId("var"), size, color, stock: Number(it.quantity), barcode: genBarcode(), price: null });
      }
      return { ...p, has_variants: true, variants, stock: sumVariantsStock(variants),
        cost_price: lastPriced ? Number(lastPriced.unit_price) : p.cost_price, updated_at: now };
    }
    return {
      ...p,
      stock: Number(p.stock) + delta,
      cost_price: lastPriced ? Number(lastPriced.unit_price) : p.cost_price,
      updated_at: now,
    };
  });
  await cacheTable("products", nextProducts);

  if (pur.supplier_name) await autoSaveSupplier(pur.supplier_name, pur.supplier_phone);
  return pur;
}

export async function deletePurchaseOffline(id: string) {
  const purchases = await getCachedTable<any>("purchases");
  const purItems = await getCachedTable<any>("purchase_items");
  const items = purItems.filter((it: any) => it.purchase_id === id);
  if (items.length) {
    const products = await getCachedTable<any>("products");
    await cacheTable("products", applyStockDelta(products, items, -1));
  }
  await cacheTable("purchases", purchases.map((p: any) => p.id === id ? { ...p, deleted_at: nowIso() } : p));
}

// Record a payment towards a purchase invoice (money we pay to the supplier)
export async function recordSupplierPayment(purchaseId: string, amount: number, note?: string) {
  const purchases = await getCachedTable<any>("purchases");
  const pur = purchases.find((p: any) => p.id === purchaseId);
  if (!pur) return null;
  const newPaid = Math.min(Number(pur.total), Number(pur.paid) + amount);
  const updated = purchases.map((p: any) => p.id === purchaseId ? { ...p, paid: newPaid, updated_at: nowIso() } : p);
  await cacheTable("purchases", updated);

  const logs = await getCachedTable<any>("supplier_payment_logs");
  const log = {
    id: localId("splog"),
    purchase_id: purchaseId,
    purchase_number: pur.purchase_number,
    supplier_name: pur.supplier_name,
    supplier_phone: pur.supplier_phone,
    amount,
    note: note || null,
    created_at: nowIso(),
  };
  await cacheTable("supplier_payment_logs", [log, ...logs]);
  return { ...pur, paid: newPaid };
}

export async function getSupplierPaymentLogs() { return getCachedTable<any>("supplier_payment_logs"); }

// ===== DAMAGED / WRITE-OFF GOODS =====
// ===== PURCHASE RETURNS (مرتجع شراء - إرجاع بضاعة للمورد) =====
async function nextPurchaseReturnNumber() {
  const current = Number(await get("pos:purchaseReturnCounter") || 1);
  await set("pos:purchaseReturnCounter", current + 1);
  return current;
}

export async function getPurchaseReturns() {
  const rows = await getCachedTable<any>("purchase_returns");
  return rows.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

// Returns items to the supplier: deducts stock, reduces what we owe the supplier for that purchase.
export async function createPurchaseReturn(purchase: any, items: any[]) {
  const now = nowIso();
  const returnNumber = await nextPurchaseReturnNumber();
  const total = items.reduce((s, it) => s + Number(it.quantity) * Number(it.unit_price), 0);
  const ret = {
    id: localId("pret"),
    return_number: returnNumber,
    purchase_id: purchase.id,
    purchase_number: purchase.purchase_number,
    supplier_name: purchase.supplier_name,
    supplier_phone: purchase.supplier_phone || null,
    total,
    reason: items.find((it: any) => it.reason)?.reason || "",
    created_at: now,
  };
  const retItems = items.map(it => ({ ...it, id: localId("pritem"), return_id: ret.id }));

  const rows = await getCachedTable<any>("purchase_returns");
  await cacheTable("purchase_returns", [ret, ...rows]);
  const allItems = await getCachedTable<any>("purchase_return_items");
  await cacheTable("purchase_return_items", [...retItems, ...allItems]);

  // Deduct stock (goods physically leave, going back to the supplier)
  const products = await getCachedTable<any>("products");
  await cacheTable("products", applyStockDelta(products, items, -1));

  // Reduce the purchase invoice total (what we owe the supplier drops accordingly)
  const purchases = await getCachedTable<any>("purchases");
  const updatedPurchases = purchases.map((p: any) => {
    if (p.id !== purchase.id) return p;
    const newTotal = Math.max(0, Number(p.total) - total);
    const newPaid = Math.min(newTotal, Number(p.paid));
    return { ...p, total: newTotal, paid: newPaid, updated_at: now };
  });
  await cacheTable("purchases", updatedPurchases);

  return ret;
}

export async function deletePurchaseReturnOffline(id: string) {
  const rows = await getCachedTable<any>("purchase_returns");
  const ret = rows.find((r: any) => r.id === id);
  if (!ret) return;
  const retItems = (await getCachedTable<any>("purchase_return_items")).filter((it: any) => it.return_id === id);

  // Restore stock and the purchase's original total
  const products = await getCachedTable<any>("products");
  await cacheTable("products", applyStockDelta(products, retItems, 1));

  const purchases = await getCachedTable<any>("purchases");
  const nextPurchases = purchases.map((p: any) => p.id === ret.purchase_id
    ? { ...p, total: Number(p.total) + Number(ret.total), updated_at: nowIso() }
    : p);
  await cacheTable("purchases", nextPurchases);

  await cacheTable("purchase_returns", rows.filter((r: any) => r.id !== id));
}

export async function getPurchaseReturnItemsAll() { return getCachedTable<any>("purchase_return_items"); }

export async function getDamagedGoods() {
  const rows = await getCachedTable<any>("damaged_goods");
  return rows.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

// Records a damaged/lost item and deducts it from stock (if matched to a real product).
export async function addDamagedGoods(entry: { product_id?: string | null; product_name: string; quantity: number; reason: string; employee_name: string }) {
  const now = nowIso();
  const row = { id: localId("dmg"), ...entry, created_at: now };
  const rows = await getCachedTable<any>("damaged_goods");
  await cacheTable("damaged_goods", [row, ...rows]);

  if (entry.product_id) {
    const products = await getCachedTable<any>("products");
    const next = products.map((p: any) => p.id === entry.product_id
      ? { ...p, stock: Math.max(0, Number(p.stock) - Number(entry.quantity)), updated_at: now }
      : p);
    await cacheTable("products", next);
  }
  return row;
}

export async function deleteDamagedGoods(id: string) {
  const rows = await getCachedTable<any>("damaged_goods");
  const entry = rows.find((r: any) => r.id === id);
  await cacheTable("damaged_goods", rows.filter((r: any) => r.id !== id));
  // Restore the stock that was deducted when the entry was recorded.
  if (entry?.product_id) {
    const products = await getCachedTable<any>("products");
    const next = products.map((p: any) => p.id === entry.product_id
      ? { ...p, stock: Number(p.stock) + Number(entry.quantity), updated_at: nowIso() }
      : p);
    await cacheTable("products", next);
  }
}

// ===== repair tickets (phone shop) =====
const REPAIR_COUNTER_KEY = `${PREFIX}repairCounter`;

export async function getRepairs() {
  const rows = await getCachedTable<any>("repairs");
  return rows.filter((r: any) => !r.deleted_at)
    .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export async function nextRepairNumber() {
  const current = Number(await get(REPAIR_COUNTER_KEY) || 1);
  await set(REPAIR_COUNTER_KEY, current + 1);
  return current;
}

export function repairRef(r: any) {
  if (!r) return "";
  const p = r.device_prefix || "";
  return p ? `${p}-${r.ticket_no}` : String(r.ticket_no ?? "");
}

export async function saveRepair(input: any, id?: string) {
  const rows = await getCachedTable<any>("repairs");
  const now = nowIso();
  if (id) {
    const next = rows.map((r: any) => r.id === id ? { ...r, ...input, updated_at: now } : r);
    await cacheTable("repairs", next);
    return next.find((r: any) => r.id === id);
  }
  const ticket = await nextRepairNumber();
  const row = {
    id: localId("rep"), ticket_no: ticket, status: "received",
    ...input, device_prefix: devicePrefix(), created_at: now, updated_at: now,
  };
  await cacheTable("repairs", [row, ...rows]);
  return row;
}

export async function deleteRepair(id: string) {
  const rows = await getCachedTable<any>("repairs");
  const now = nowIso();
  await cacheTable("repairs", rows.map((r: any) => r.id === id ? { ...r, deleted_at: now, updated_at: now } : r));
}

// ===== شراء جهاز من عميل واستبدال (محل موبايلات) =====
export async function getDeals() {
  const rows = await getCachedTable<any>("deals");
  return rows.filter((d: any) => !d.deleted_at)
    .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

// A device coming into the shop becomes a product you can sell later (stock 1).
async function deviceToProduct(deal: any) {
  const name = [deal.brand, deal.model].filter(Boolean).join(" ").trim() || deal.device_name || "جهاز";
  const row = await saveProductOffline({
    name,
    sku: null, barcode: null, category: "موبايلات", unit: "قطعة",
    cost_price: Number(deal.price) || 0,
    sell_price: 0,
    stock: 1,
    min_stock: 0,
    image: null, image_thumb: null,
    has_variants: false, variants: [],
    brand: deal.brand || null, model: deal.model || null,
    storage_ram: deal.storage_ram || null, color: deal.color || null,
    condition: deal.condition || "used",
    serial_code: deal.serial_code || null,
    warranty_months: 0,
    source_deal_id: deal.id,
  }, undefined);
  return row?.id || null;
}

export async function saveDeal(input: any) {
  const now = nowIso();
  const row = { id: localId("deal"), device_prefix: devicePrefix(), created_at: now, updated_at: now, ...input };
  const product = await deviceToProduct(row);
  const withProduct = { ...row, product_id: product };
  const rows = await getCachedTable<any>("deals");
  await cacheTable("deals", [withProduct, ...rows]);
  return withProduct;
}

export async function deleteDeal(id: string) {
  const rows = await getCachedTable<any>("deals");
  const deal = rows.find((d: any) => d.id === id);
  const now = nowIso();
  await cacheTable("deals", rows.map((d: any) => d.id === id ? { ...d, deleted_at: now, updated_at: now } : d));
  // take the device back out of stock
  if (deal?.product_id) {
    const products = await getCachedTable<any>("products");
    await cacheTable("products", products.map((p: any) => p.id === deal.product_id
      ? { ...p, stock: Math.max(0, Number(p.stock) - 1), updated_at: now } : p));
  }
}
