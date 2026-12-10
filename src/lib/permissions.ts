import { getCachedTable, cacheTable, localId } from "@/lib/offlineDb";

export type AppRole = "admin" | "cashier" | "warehouse" | "accountant";

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: "مدير", cashier: "كاشير", warehouse: "موظف مخزن", accountant: "محاسب",
};

export const ALL_ROLES: AppRole[] = ["admin", "cashier", "warehouse", "accountant"];

// Which pages each role can see. Admin sees everything ("*").
// Paths are matched by exact match or prefix (except "/" which is exact-only).
export const ROLE_PAGES: Record<AppRole, string[]> = {
  admin: ["*"],
  cashier: ["/", "/invoices", "/customers", "/returns", "/installments"],
  warehouse: ["/products", "/inventory", "/suppliers", "/damaged-goods", "/dashboard"],
  accountant: ["/dashboard", "/reports", "/customers", "/suppliers", "/invoices", "/installments", "/audit-log"],
};

export function canAccess(role: AppRole | null | undefined, path: string) {
  if (!role) return true; // no employee chosen yet: don't block, EmployeeGate handles it
  const allowed = ROLE_PAGES[role] || [];
  if (allowed.includes("*")) return true;
  return allowed.some((p) => (p === "/" ? path === "/" : path === p || path.startsWith(p + "/")));
}

export function firstAllowedPath(role: AppRole) {
  const allowed = ROLE_PAGES[role] || [];
  if (allowed.includes("*")) return "/dashboard";
  return allowed[0] || "/";
}

// ── Employees (local identity used for attribution + UI permission filtering) ──
// NOTE: this is a lightweight, device-level identity layer for attribution and
// hiding menu items — not a secure authentication boundary. Anyone who knows the
// shared app password can still pick any employee name. For real per-user
// security, wire up Supabase Auth + RLS policies keyed off user_roles.
export interface Employee { id: string; name: string; role: AppRole; created_at: string; }

export async function getEmployees(): Promise<Employee[]> {
  return getCachedTable<Employee>("employees");
}

export async function saveEmployee(form: { name: string; role: AppRole }, editId?: string) {
  const rows = await getEmployees();
  const id = editId || localId("emp");
  const existing = editId ? rows.find((r) => r.id === editId) : null;
  const row: Employee = { id, name: form.name, role: form.role, created_at: existing?.created_at || new Date().toISOString() };
  const next = rows.some((r) => r.id === id) ? rows.map((r) => (r.id === id ? row : r)) : [...rows, row];
  await cacheTable("employees", next);
  return row;
}

export async function deleteEmployee(id: string) {
  const rows = await getEmployees();
  await cacheTable("employees", rows.filter((r) => r.id !== id));
}

const CURRENT_KEY = "pos.employee";

export function getCurrentEmployee(): Employee | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(CURRENT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function setCurrentEmployee(emp: Employee | null) {
  if (typeof window === "undefined") return;
  if (emp) localStorage.setItem(CURRENT_KEY, JSON.stringify(emp));
  else localStorage.removeItem(CURRENT_KEY);
}
