import { getCachedTable, cacheTable, localId } from "@/lib/offlineDb";
import { getCurrentEmployee, ROLE_LABELS } from "@/lib/permissions";

export type AuditAction = "create" | "update" | "delete" | "cancel" | "payment" | "return";
export type AuditEntity =
  | "product" | "category" | "unit" | "customer" | "supplier"
  | "invoice" | "purchase" | "return" | "payment" | "settings" | "user" | "backup";

interface LogAuditParams {
  entity: AuditEntity;
  entityId?: string | null;
  action: AuditAction;
  summary: string;
  before?: any;
  after?: any;
}

function currentUserName() {
  const emp = getCurrentEmployee();
  if (emp) return `${emp.name} (${ROLE_LABELS[emp.role]})`;
  if (typeof window === "undefined") return "مستخدم";
  return localStorage.getItem("pos.userName") || "مستخدم غير محدد";
}

// Audit entries are append-only: never edited or deleted through the app UI.
export async function logAudit({ entity, entityId, action, summary, before, after }: LogAuditParams) {
  const logs = await getCachedTable<any>("audit_log");
  const entry = {
    id: localId("audit"),
    entity,
    entity_id: entityId || null,
    action,
    summary,
    before: before ?? null,
    after: after ?? null,
    user_name: currentUserName(),
    created_at: new Date().toISOString(),
  };
  await cacheTable("audit_log", [entry, ...logs]);
  return entry;
}

export async function getAuditLog() {
  const logs = await getCachedTable<any>("audit_log");
  return logs.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export const ACTION_LABELS: Record<AuditAction, string> = {
  create: "إنشاء", update: "تعديل", delete: "حذف",
  cancel: "إلغاء", payment: "سداد", return: "مرتجع",
};

export const ENTITY_LABELS: Record<AuditEntity, string> = {
  product: "منتج", category: "تصنيف", unit: "وحدة بيع",
  customer: "عميل", supplier: "مورد", invoice: "فاتورة",
  purchase: "فاتورة شراء", return: "مرتجع", payment: "دفعة",
  settings: "الإعدادات", user: "مستخدم", backup: "نسخة احتياطية",
};
