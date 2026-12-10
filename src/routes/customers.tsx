import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { fmt } from "@/lib/format";
import { logAudit } from "@/lib/auditLog";
import { useStoreSettings } from "@/hooks/useStore";
import {
  getCachedTable, cacheTable, localId, getInvoices, recordPayment,
  getPaymentLogs, createManualInvoice,
} from "@/lib/offlineDb";
import {
  Plus, Search, User, Phone, MapPin, ChevronLeft,
  Trash2, Pencil, DollarSign, CheckCircle2, AlertCircle,
  CreditCard, TrendingDown, Receipt, Wallet, Users,
  History, ChevronDown, ChevronUp,
  PlusCircle, Minus, Package, ArrowDownCircle, BookOpen,
  CalendarDays,
} from "lucide-react";

export const Route = createFileRoute("/customers")({ component: CustomersPage });

const emptyForm = { name: "", phone: "", address: "", payment_type: "cash", notes: "" };

async function getCustomers() { return getCachedTable<any>("customers"); }

async function saveCustomer(form: any, editId?: string) {
  const rows = await getCachedTable<any>("customers");
  const id = editId || localId("cust");
  const now = new Date().toISOString();
  const existing = editId ? rows.find((r: any) => r.id === editId) : null;
  const row = { ...emptyForm, ...form, id, created_at: existing?.created_at || now, updated_at: now };
  const next = rows.some((r: any) => r.id === id)
    ? rows.map((r: any) => (r.id === id ? row : r))
    : [row, ...rows];
  await cacheTable("customers", next);
  return row;
}

async function deleteCustomer(id: string) {
  const rows = await getCachedTable<any>("customers");
  await cacheTable("customers", rows.filter((r: any) => r.id !== id));
}

function useCustomerStats(cust: any, invoices: any[]) {
  return useMemo(() => {
    const custInvs = invoices
      .filter((i: any) => !i.deleted_at && (
        i.customer_name?.trim().toLowerCase() === cust.name?.trim().toLowerCase() ||
        (cust.phone && i.customer_phone && i.customer_phone === cust.phone)
      ))
      .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const totalInvoices = custInvs.reduce((s: number, i: any) => s + Number(i.total), 0);
    const totalPaid     = custInvs.reduce((s: number, i: any) => s + Number(i.paid), 0);
    const remaining     = Math.max(0, totalInvoices - totalPaid);
    const paidInvs      = custInvs.filter((i: any) => Math.max(0, Number(i.total) - Number(i.paid)) === 0);
    const unpaidInvs    = custInvs.filter((i: any) => Math.max(0, Number(i.total) - Number(i.paid)) > 0);
    const installInvs   = custInvs.filter((i: any) => i.payment_method === "installment");
    const debtInvs      = custInvs.filter((i: any) => i.payment_method !== "installment" && Math.max(0, Number(i.total) - Number(i.paid)) > 0);
    const lastPayment   = custInvs.filter((i: any) => Number(i.paid) > 0)[0];
    return { custInvs, totalInvoices, totalPaid, remaining, paidInvs, unpaidInvs, installInvs, debtInvs, lastPayment };
  }, [cust, invoices]);
}

// ─── MANUAL INVOICE MODAL ────────────────────────────────────────────────────
function ManualInvoiceModal({ cust, open, onClose, currency, onSuccess }: any) {
  const emptyItem = () => ({ id: localId("mi"), product_name: "", quantity: 1, unit_price: 0, total: 0 });
  const [items,   setItems]   = useState([emptyItem()]);
  const [invDate, setInvDate] = useState(new Date().toISOString().slice(0, 10));
  const [method,  setMethod]  = useState("cash");
  const [paidAmt, setPaidAmt] = useState("");
  const [notes,   setNotes]   = useState("");
  const [saving,  setSaving]  = useState(false);

  const totalAmt = items.reduce((s, it) => s + Number(it.total), 0);

  function updateItem(idx: number, field: string, val: any) {
    setItems(prev => prev.map((it, i) => {
      if (i !== idx) return it;
      const next: any = { ...it, [field]: val };
      if (field === "quantity" || field === "unit_price") {
        next.total = Number(next.quantity || 0) * Number(next.unit_price || 0);
      }
      return next;
    }));
  }

  function addItem() { setItems(p => [...p, emptyItem()]); }
  function removeItem(idx: number) { if (items.length > 1) setItems(p => p.filter((_, i) => i !== idx)); }

  async function save() {
    if (!items.some(it => it.product_name.trim())) { toast.error("أضف منتج واحد على الأقل"); return; }
    setSaving(true);
    try {
      const validItems = items.filter(it => it.product_name.trim()).map(it => ({
        product_name: it.product_name,
        quantity: Number(it.quantity),
        unit_price: Number(it.unit_price),
        total: Number(it.total),
        product_id: null,
      }));
      const paid = Math.min(totalAmt, Math.max(0, Number(paidAmt) || 0));
      await createManualInvoice({
        customer_name: cust.name,
        customer_phone: cust.phone || null,
        total: totalAmt, paid,
        payment_method: method, notes,
        created_at: new Date(invDate).toISOString(),
      }, validItems);
      toast.success("تم إضافة الفاتورة القديمة");
      onSuccess(); onClose();
      setItems([emptyItem()]); setInvDate(new Date().toISOString().slice(0, 10));
      setMethod("cash"); setPaidAmt(""); setNotes("");
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-purple-500" />
            إضافة فاتورة قديمة — {cust?.name}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1 block">تاريخ الفاتورة</Label>
              <Input type="date" value={invDate} onChange={e => setInvDate(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1 block">طريقة الدفع</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">💵 كاش</SelectItem>
                  <SelectItem value="card">💳 بطاقة</SelectItem>
                  <SelectItem value="transfer">📲 تحويل</SelectItem>
                  <SelectItem value="installment">🗓 تقسيط</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <Label>المنتجات / الأصناف</Label>
              <Button variant="outline" size="sm" onClick={addItem}>
                <PlusCircle className="h-3.5 w-3.5 ml-1" /> إضافة صنف
              </Button>
            </div>
            <div className="space-y-1.5">
              <div className="grid grid-cols-12 gap-1 text-xs text-muted-foreground px-2">
                <div className="col-span-5">اسم الصنف</div>
                <div className="col-span-2 text-center">الكمية</div>
                <div className="col-span-3 text-center">السعر</div>
                <div className="col-span-1 text-center">الإجمالي</div>
                <div className="col-span-1"></div>
              </div>
              {items.map((it, idx) => (
                <div key={it.id} className="grid grid-cols-12 gap-1.5 items-center bg-muted/30 rounded-lg p-2">
                  <div className="col-span-5">
                    <Input placeholder="اسم المنتج / الصنف" value={it.product_name}
                      onChange={e => updateItem(idx, "product_name", e.target.value)} className="text-sm" />
                  </div>
                  <div className="col-span-2">
                    <Input type="number" min="1" placeholder="الكمية" value={it.quantity}
                      onChange={e => updateItem(idx, "quantity", e.target.value)} className="text-sm text-center" />
                  </div>
                  <div className="col-span-3">
                    <Input type="number" min="0" placeholder="السعر" value={it.unit_price}
                      onChange={e => updateItem(idx, "unit_price", e.target.value)} className="text-sm text-center" />
                  </div>
                  <div className="col-span-1 text-center text-xs font-bold text-primary">{fmt(it.total, currency)}</div>
                  <div className="col-span-1 flex justify-center">
                    <button onClick={() => removeItem(idx)} className="text-muted-foreground hover:text-red-500 transition-colors">
                      <Minus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-muted/40 rounded-lg p-3 space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">الإجمالي</span>
              <span className="font-bold text-lg">{fmt(totalAmt, currency)}</span>
            </div>
            <div>
              <Label className="mb-1 block text-sm">المبلغ المدفوع (اتركه فاضي لو مدفوعش حاجة)</Label>
              <Input type="number" min="0" max={totalAmt}
                placeholder={`0 — ${fmt(totalAmt, currency)}`}
                value={paidAmt} onChange={e => setPaidAmt(e.target.value)} />
            </div>
            {totalAmt > 0 && (
              <div className="flex justify-between text-sm border-t pt-2">
                <span className="text-muted-foreground">الباقي</span>
                <span className={`font-bold ${totalAmt - Number(paidAmt || 0) > 0 ? "text-red-500" : "text-green-600"}`}>
                  {fmt(Math.max(0, totalAmt - Number(paidAmt || 0)), currency)}
                </span>
              </div>
            )}
          </div>

          <div>
            <Label className="mb-1 block">ملاحظات (اختياري)</Label>
            <Textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="ملاحظات عن الفاتورة..." rows={2} />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button className="bg-purple-600 hover:bg-purple-700" onClick={save} disabled={saving}>
            {saving ? "جاري الحفظ..." : "حفظ الفاتورة"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── PAYMENT LOG SECTION ─────────────────────────────────────────────────────
function PaymentLogSection({ cust, paymentLogs, currency }: any) {
  const [expanded, setExpanded] = useState(false);
  const logs = useMemo(() =>
    paymentLogs
      .filter((l: any) =>
        l.customer_name?.trim().toLowerCase() === cust.name?.trim().toLowerCase() ||
        (cust.phone && l.customer_phone && l.customer_phone === cust.phone),
      )
      .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [paymentLogs, cust],
  );
  if (logs.length === 0) return null;
  const totalPaidViaLogs = logs.reduce((s: number, l: any) => s + Number(l.amount), 0);

  return (
    <Card className="overflow-hidden border-green-200">
      <button
        className="w-full p-3 flex items-center justify-between bg-green-50 dark:bg-green-950 hover:bg-green-100 transition-colors"
        onClick={() => setExpanded(e => !e)}>
        <div className="flex items-center gap-2 font-bold text-green-700">
          <History className="h-4 w-4" /> سجل الدفعات
          <Badge className="bg-green-600 text-white text-xs">{logs.length} دفعة</Badge>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-green-600">إجمالي: {fmt(totalPaidViaLogs, currency)}</span>
          {expanded ? <ChevronUp className="h-4 w-4 text-green-600" /> : <ChevronDown className="h-4 w-4 text-green-600" />}
        </div>
      </button>
      {expanded && (
        <div className="divide-y">
          {logs.map((log: any) => (
            <div key={log.id} className="p-3 flex items-center justify-between hover:bg-muted/20 text-sm">
              <div className="flex items-center gap-3">
                <div className="bg-green-100 text-green-600 rounded-full p-1.5">
                  <ArrowDownCircle className="h-3.5 w-3.5" />
                </div>
                <div>
                  <div className="font-semibold text-green-700">{fmt(log.amount, currency)}</div>
                  <div className="text-xs text-muted-foreground flex gap-2">
                    <span className="flex items-center gap-1">
                      <CalendarDays className="h-3 w-3" />
                      {new Date(log.created_at).toLocaleDateString("ar-EG-u-nu-latn", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </span>
                    {log.invoice_number && <span className="text-primary">فاتورة #{log.invoice_number}</span>}
                  </div>
                  {log.note && <div className="text-xs text-muted-foreground italic">{log.note}</div>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// ─── DETAIL VIEW ─────────────────────────────────────────────────────────────
function CustomerDetail({ cust, onBack, onEdit, onDelete, invoices, paymentLogs, currency, qc }: any) {
  const nav = useNavigate();
  const stats = useCustomerStats(cust, invoices);
  const [payModal,      setPayModal]     = useState<any>(null);
  const [payAmount,     setPayAmount]    = useState("");
  const [payNote,       setPayNote]      = useState("");
  const [detailTab,     setDetailTab]    = useState<"all"|"unpaid"|"paid"|"install"|"debt">("all");
  const [manualOpen,    setManualOpen]   = useState(false);
  const [expandedInv,   setExpandedInv] = useState<string | null>(null);

  const { data: allItems = [] } = useQuery({
    queryKey: ["invoice_items"],
    queryFn: () => getCachedTable<any>("invoice_items"),
    staleTime: 0,
  });

  const payMut = useMutation({
    mutationFn: ({ invoiceId, amount, note }: any) => recordPayment(invoiceId, amount, note),
    onSuccess: (data, vars) => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["payment_logs"] });
      logAudit({
        entity: "payment", entityId: vars.invoiceId, action: "payment",
        summary: `سداد ${fmt(vars.amount, currency)} لفاتورة #${data?.invoice_number || ""}`,
      });
      toast.success("تم تسجيل الدفعة");
      setPayModal(null); setPayAmount(""); setPayNote("");
    },
  });

  const tabInvs: Record<string, any[]> = {
    all: stats.custInvs, unpaid: stats.unpaidInvs,
    paid: stats.paidInvs, install: stats.installInvs, debt: stats.debtInvs,
  };

  const tabs = [
    { key: "all",     label: "كل الفواتير",  count: stats.custInvs.length,    color: "" },
    { key: "unpaid",  label: "لسه فاضل",      count: stats.unpaidInvs.length,  color: "text-red-500" },
    { key: "paid",    label: "تم الدفع",       count: stats.paidInvs.length,    color: "text-green-600" },
    { key: "install", label: "تقسيط",          count: stats.installInvs.length, color: "text-blue-500" },
    { key: "debt",    label: "مديونات",        count: stats.debtInvs.length,    color: "text-orange-500" },
  ];

  const logsByInvoice = useMemo(() => {
    const map: Record<string, any[]> = {};
    paymentLogs
      .filter((l: any) =>
        l.customer_name?.trim().toLowerCase() === cust.name?.trim().toLowerCase() ||
        (cust.phone && l.customer_phone && l.customer_phone === cust.phone),
      )
      .forEach((l: any) => {
        if (!map[l.invoice_id]) map[l.invoice_id] = [];
        map[l.invoice_id].push(l);
      });
    return map;
  }, [paymentLogs, cust]);

  return (
    <div className="p-4 max-w-5xl mx-auto space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <button onClick={onBack} className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors text-sm">
          <ChevronLeft className="h-4 w-4" /> رجوع
        </button>
        <div className="flex gap-2 flex-wrap">
          <Button size="sm" variant="outline" className="text-purple-600 border-purple-300 hover:bg-purple-50" onClick={() => setManualOpen(true)}>
            <BookOpen className="h-3.5 w-3.5 ml-1" /> فاتورة قديمة
          </Button>
          <Button size="sm" variant="outline" onClick={() => onEdit(cust)}><Pencil className="h-3.5 w-3.5 ml-1" /> تعديل</Button>
          <Button size="sm" variant="destructive" onClick={() => { if (confirm("حذف العميل؟")) onDelete(cust.id); }}>
            <Trash2 className="h-3.5 w-3.5 ml-1" /> حذف
          </Button>
        </div>
      </div>

      <Card className="p-5">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div className="flex items-center gap-4">
            <div className={`rounded-full p-3 ${stats.remaining > 0 ? "bg-red-100 text-red-600" : "bg-green-100 text-green-600"}`}>
              <User className="h-7 w-7" />
            </div>
            <div>
              <h2 className="text-xl font-bold">{cust.name}</h2>
              <div className="flex flex-wrap gap-3 mt-1 text-sm text-muted-foreground">
                {cust.phone   && <span className="flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{cust.phone}</span>}
                {cust.address && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{cust.address}</span>}
              </div>
              {cust.notes && <p className="text-sm text-muted-foreground mt-1 italic">{cust.notes}</p>}
            </div>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Badge variant={cust.payment_type === "installment" ? "destructive" : "secondary"}>
              {cust.payment_type === "installment" ? "🗓 تقسيط" : "💵 كاش"}
            </Badge>
            {stats.remaining > 0
              ? <Badge variant="destructive">⚠️ عليه {fmt(stats.remaining, currency)}</Badge>
              : stats.custInvs.length > 0
              ? <Badge className="bg-green-600 text-white">✅ حسابه خلاص</Badge>
              : null}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "إجمالي الطلبات", val: fmt(stats.totalInvoices, currency), icon: Receipt,      color: "text-blue-500",   bg: "bg-blue-50 dark:bg-blue-950" },
          { label: "إجمالي المدفوع", val: fmt(stats.totalPaid, currency),     icon: Wallet,       color: "text-green-600",  bg: "bg-green-50 dark:bg-green-950" },
          { label: "الباقي عليه",    val: fmt(stats.remaining, currency),     icon: TrendingDown, color: stats.remaining > 0 ? "text-red-500" : "text-green-600", bg: stats.remaining > 0 ? "bg-red-50 dark:bg-red-950" : "bg-green-50 dark:bg-green-950" },
          { label: "عدد الفواتير",   val: stats.custInvs.length,             icon: Users,        color: "text-purple-500", bg: "bg-purple-50 dark:bg-purple-950" },
        ].map(s => (
          <Card key={s.label} className={`p-4 ${s.bg}`}>
            <s.icon className={`h-5 w-5 ${s.color} mb-2`} />
            <div className={`text-xl font-bold ${s.color}`}>{s.val}</div>
            <div className="text-xs text-muted-foreground mt-1">{s.label}</div>
          </Card>
        ))}
      </div>

      {stats.lastPayment && (
        <Card className="p-3 flex items-center gap-3 bg-green-50 dark:bg-green-950 border-green-200">
          <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0" />
          <div className="text-sm">
            <span className="text-muted-foreground">آخر دفعة: </span>
            <span className="font-bold text-green-700">{fmt(stats.lastPayment.paid, currency)}</span>
            <span className="text-muted-foreground mr-2">بتاريخ {new Date(stats.lastPayment.created_at).toLocaleDateString("ar-EG-u-nu-latn")}</span>
          </div>
        </Card>
      )}

      <PaymentLogSection cust={cust} paymentLogs={paymentLogs} currency={currency} />

      <div className="flex gap-2 flex-wrap">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setDetailTab(t.key as any)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-all ${detailTab === t.key ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}>
            {t.label} <span className={`font-bold ${t.color}`}>({t.count})</span>
          </button>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="p-3 border-b flex items-center justify-between">
          <span className="font-bold">📊 كشف الحساب</span>
          <div className="flex items-center gap-3">
            {stats.remaining > 0 && (
              <span className="text-red-500 text-sm font-semibold">إجمالي الدين: {fmt(stats.remaining, currency)}</span>
            )}
            <Button size="sm" variant="outline" className="text-purple-600 border-purple-300 hover:bg-purple-50 text-xs"
              onClick={() => setManualOpen(true)}>
              <PlusCircle className="h-3 w-3 ml-1" /> فاتورة قديمة
            </Button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr className="text-right">
                <th className="p-3">#</th>
                <th className="p-3">التاريخ</th>
                <th className="p-3">الإجمالي</th>
                <th className="p-3">المدفوع</th>
                <th className="p-3">الباقي</th>
                <th className="p-3">نوع الدفع</th>
                <th className="p-3">الحالة</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {tabInvs[detailTab].length === 0 && (
                <tr><td colSpan={8} className="text-center p-8 text-muted-foreground">لا توجد فواتير في هذا القسم</td></tr>
              )}
              {tabInvs[detailTab].map((inv: any) => {
                const rem        = Math.max(0, Number(inv.total) - Number(inv.paid));
                const mIcon: any = { cash: "💵", card: "💳", transfer: "📲", installment: "🗓" };
                const mName: any = { cash: "كاش", card: "بطاقة", transfer: "تحويل", installment: "تقسيط" };
                const invLogs    = logsByInvoice[inv.id] || [];
                const isExp      = expandedInv === inv.id;
                const invItems   = allItems.filter((it: any) => it.invoice_id === inv.id);
                const hasDetails = invLogs.length > 0 || invItems.length > 0;

                return (
                  <>
                    <tr key={inv.id} className={`border-t hover:bg-muted/30 ${inv.is_manual ? "bg-purple-50/30 dark:bg-purple-950/20" : ""}`}>
                      <td className="p-3">
                        <div className="flex items-center gap-1">
                          {inv.is_manual && <span title="فاتورة يدوية" className="text-purple-400 text-xs">📋</span>}
                          <span className="font-bold text-primary cursor-pointer hover:underline"
                            onClick={() => nav({ to: "/invoices/$id", params: { id: inv.id } })}>
                            #{inv.invoice_number}
                          </span>
                        </div>
                      </td>
                      <td className="p-3 text-muted-foreground text-xs">
                        {new Date(inv.created_at).toLocaleDateString("ar-EG-u-nu-latn", { year: "numeric", month: "short", day: "numeric" })}
                      </td>
                      <td className="p-3 font-semibold">{fmt(inv.total, currency)}</td>
                      <td className="p-3 text-green-600 font-semibold">{fmt(inv.paid, currency)}</td>
                      <td className="p-3">{rem > 0 ? <span className="text-red-500 font-bold">{fmt(rem, currency)}</span> : <span className="text-green-600">—</span>}</td>
                      <td className="p-3"><Badge variant="outline">{mIcon[inv.payment_method]} {mName[inv.payment_method] || inv.payment_method}</Badge></td>
                      <td className="p-3">
                        {rem === 0
                          ? <Badge className="bg-green-100 text-green-700 border-green-200">✓ مدفوع</Badge>
                          : inv.payment_method === "installment"
                          ? <Badge className="bg-blue-100 text-blue-700 border-blue-200">🗓 قسط</Badge>
                          : <Badge variant="destructive">⚠️ دين</Badge>}
                      </td>
                      <td className="p-3">
                        <div className="flex gap-1 items-center">
                          {rem > 0 && (
                            <Button size="sm" variant="outline" className="text-green-600 border-green-300 hover:bg-green-50 text-xs h-7"
                              onClick={() => { setPayModal(inv); setPayAmount(String(rem)); setPayNote(""); }}>
                              <DollarSign className="h-3 w-3 ml-1" /> دفعة
                            </Button>
                          )}
                          {hasDetails && (
                            <button onClick={() => setExpandedInv(isExp ? null : inv.id)}
                              className="text-muted-foreground hover:text-primary transition-colors p-1">
                              {isExp ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {isExp && (
                      <tr key={`${inv.id}-exp`}>
                        <td colSpan={8} className="p-0">
                          <div className="bg-muted/20 border-t px-4 py-3 space-y-3">
                            {invItems.length > 0 && (
                              <div>
                                <div className="text-xs font-bold text-muted-foreground mb-1 flex items-center gap-1">
                                  <Package className="h-3 w-3" /> الأصناف
                                </div>
                                <div className="space-y-1">
                                  {invItems.map((it: any) => (
                                    <div key={it.id} className="flex items-center justify-between text-xs bg-white dark:bg-zinc-900 rounded px-3 py-1.5 border">
                                      <span>{it.product_name}</span>
                                      <span className="text-muted-foreground">{it.quantity} × {fmt(it.unit_price, currency)}</span>
                                      <span className="font-semibold">{fmt(it.total, currency)}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                            {invLogs.length > 0 && (
                              <div>
                                <div className="text-xs font-bold text-muted-foreground mb-1 flex items-center gap-1">
                                  <History className="h-3 w-3" /> سجل الدفعات على هذه الفاتورة
                                </div>
                                <div className="space-y-1">
                                  {invLogs
                                    .sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
                                    .map((log: any, idx: number) => (
                                      <div key={log.id} className="flex items-center justify-between text-xs bg-green-50 dark:bg-green-950 rounded px-3 py-1.5 border border-green-100">
                                        <span className="text-muted-foreground flex items-center gap-1">
                                          <ArrowDownCircle className="h-3 w-3 text-green-500" /> دفعة {idx + 1}
                                        </span>
                                        <span className="text-muted-foreground">
                                          {new Date(log.created_at).toLocaleDateString("ar-EG-u-nu-latn", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                                        </span>
                                        <div className="text-left">
                                          <div className="font-bold text-green-600">{fmt(log.amount, currency)}</div>
                                          {log.note && <div className="text-muted-foreground italic">{log.note}</div>}
                                        </div>
                                      </div>
                                    ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </>
                );
              })}
            </tbody>
            {tabInvs[detailTab].length > 0 && (
              <tfoot className="bg-muted/50 font-bold border-t-2 text-sm">
                <tr>
                  <td colSpan={2} className="p-3">الإجمالي</td>
                  <td className="p-3 text-blue-600">{fmt(tabInvs[detailTab].reduce((s: number, i: any) => s + Number(i.total), 0), currency)}</td>
                  <td className="p-3 text-green-600">{fmt(tabInvs[detailTab].reduce((s: number, i: any) => s + Number(i.paid), 0), currency)}</td>
                  <td className="p-3 text-red-500">{fmt(tabInvs[detailTab].reduce((s: number, i: any) => s + Math.max(0, Number(i.total) - Number(i.paid)), 0), currency)}</td>
                  <td colSpan={3}></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Card>

      <ManualInvoiceModal
        cust={cust} open={manualOpen} currency={currency}
        onClose={() => setManualOpen(false)}
        onSuccess={() => {
          qc.invalidateQueries({ queryKey: ["invoices"] });
          qc.invalidateQueries({ queryKey: ["invoice_items"] });
          qc.invalidateQueries({ queryKey: ["customers"] });
        }}
      />

      <Dialog open={!!payModal} onOpenChange={o => { if (!o) { setPayModal(null); setPayAmount(""); setPayNote(""); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>💰 تسجيل دفعة — فاتورة #{payModal?.invoice_number}</DialogTitle></DialogHeader>
          {payModal && (
            <div className="space-y-4">
              <div className="bg-muted rounded-lg p-3 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">إجمالي الفاتورة</span><span className="font-bold">{fmt(payModal.total, currency)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">المدفوع</span><span className="text-green-600 font-bold">{fmt(payModal.paid, currency)}</span></div>
                <div className="flex justify-between border-t pt-2"><span className="font-bold">الباقي</span><span className="text-red-500 font-bold text-base">{fmt(Math.max(0, Number(payModal.total) - Number(payModal.paid)), currency)}</span></div>
              </div>

              {logsByInvoice[payModal.id]?.length > 0 && (
                <div className="border rounded-lg overflow-hidden">
                  <div className="bg-muted/50 px-3 py-1.5 text-xs font-bold text-muted-foreground flex items-center gap-1">
                    <History className="h-3 w-3" /> الدفعات السابقة
                  </div>
                  <div className="divide-y">
                    {logsByInvoice[payModal.id]
                      .sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
                      .map((log: any, idx: number) => (
                        <div key={log.id} className="px-3 py-2 flex justify-between text-xs">
                          <div>
                            <div className="text-muted-foreground">دفعة {idx + 1} — {new Date(log.created_at).toLocaleDateString("ar-EG-u-nu-latn", { month: "short", day: "numeric", year: "numeric" })}</div>
                            {log.note && <div className="text-muted-foreground italic">{log.note}</div>}
                          </div>
                          <span className="font-bold text-green-600">{fmt(log.amount, currency)}</span>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              <div>
                <Label className="mb-1 block">مبلغ الدفعة</Label>
                <Input type="number" value={payAmount} onChange={e => setPayAmount(e.target.value)}
                  autoFocus placeholder="0" className="text-xl font-bold text-center h-12" />
              </div>
              <div className="grid grid-cols-4 gap-2">
                {[25, 50, 75, 100].map(pct => {
                  const rem = Math.max(0, Number(payModal.total) - Number(payModal.paid));
                  return <Button key={pct} variant="outline" size="sm" onClick={() => setPayAmount(String(Math.round(rem * pct / 100)))}>{pct}%</Button>;
                })}
              </div>
              <div>
                <Label className="mb-1 block">ملاحظة (اختياري)</Label>
                <Input value={payNote} onChange={e => setPayNote(e.target.value)} placeholder="مثلاً: دفع بالتحويل..." />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setPayModal(null); setPayAmount(""); setPayNote(""); }}>إلغاء</Button>
            <Button className="bg-green-600 hover:bg-green-700" onClick={() => {
              const amt = Number(payAmount);
              if (!amt || amt <= 0) { toast.error("اكتب مبلغ صحيح"); return; }
              const rem = Math.max(0, Number(payModal.total) - Number(payModal.paid));
              if (amt > rem) { toast.error(`المبلغ أكبر من الباقي (${fmt(rem, currency)})`); return; }
              payMut.mutate({ invoiceId: payModal.id, amount: amt, note: payNote || undefined });
            }} disabled={payMut.isPending}>تأكيد الدفع</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── MAIN LIST ────────────────────────────────────────────────────────────────
function CustomersPage() {
  const qc = useQueryClient();
  const { data: store } = useStoreSettings();
  const currency = store?.currency || "ج.م";

  const [search,   setSearch]   = useState("");
  const [tab,      setTab]      = useState<"all"|"debt"|"install"|"paid"|"cleared">("all");
  const [open,     setOpen]     = useState(false);
  const [edit,     setEdit]     = useState<any>(null);
  const [form,     setForm]     = useState<any>(emptyForm);
  const [selected, setSelected] = useState<any>(null);

  const { data: customers   = [] } = useQuery({ queryKey: ["customers"],    queryFn: getCustomers,                             staleTime: 0 });
  const { data: invoices    = [] } = useQuery({ queryKey: ["invoices"],     queryFn: getInvoices,                              staleTime: 0 });
  const { data: paymentLogs = [] } = useQuery({ queryKey: ["payment_logs"], queryFn: () => getCachedTable<any>("payment_logs"), staleTime: 0 });

  const saveMut = useMutation({
    mutationFn: ({ form, editId }: any) => saveCustomer(form, editId),
    onSuccess: (row, vars) => {
      qc.invalidateQueries({ queryKey: ["customers"] });
      logAudit({
        entity: "customer", entityId: row?.id, action: vars.editId ? "update" : "create",
        summary: `${vars.editId ? "تعديل" : "إضافة"} عميل: ${row?.name || vars.form?.name}`, after: row,
      });
      toast.success(edit ? "تم التعديل" : "تمت الإضافة");
      setOpen(false); setEdit(null); setForm(emptyForm);
    },
  });

  const delMut = useMutation({
    mutationFn: deleteCustomer,
    onSuccess: (_data, id) => {
      const c = customers.find((x: any) => x.id === id);
      qc.invalidateQueries({ queryKey: ["customers"] });
      logAudit({ entity: "customer", entityId: id, action: "delete", summary: `حذف عميل: ${c?.name || id}` });
      toast.success("تم الحذف"); setSelected(null);
    },
  });

  const f = (k: string, v: any) => setForm((p: any) => ({ ...p, [k]: v }));

  const enriched = useMemo(() =>
    customers.map((c: any) => {
      const custInvs    = invoices.filter((i: any) => !i.deleted_at && (
        i.customer_name?.trim().toLowerCase() === c.name?.trim().toLowerCase() ||
        (c.phone && i.customer_phone && i.customer_phone === c.phone)
      ));
      const totalInvoices = custInvs.reduce((s: number, i: any) => s + Number(i.total), 0);
      const totalPaid     = custInvs.reduce((s: number, i: any) => s + Number(i.paid), 0);
      const remaining     = Math.max(0, totalInvoices - totalPaid);
      const hasInstall    = custInvs.some((i: any) => i.payment_method === "installment");
      const hasDebt       = custInvs.some((i: any) => i.payment_method !== "installment" && Math.max(0, Number(i.total) - Number(i.paid)) > 0);
      const logCount      = paymentLogs.filter((l: any) =>
        l.customer_name?.trim().toLowerCase() === c.name?.trim().toLowerCase() ||
        (c.phone && l.customer_phone && l.customer_phone === c.phone),
      ).length;
      return { ...c, totalInvoices, totalPaid, remaining, count: custInvs.length, hasInstall, hasDebt, logCount };
    }),
    [customers, invoices, paymentLogs],
  );

  const totalDebt      = enriched.reduce((s: number, c: any) => s + c.remaining, 0);
  const totalDebtCount = enriched.filter((c: any) => c.remaining > 0).length;
  const installCount   = enriched.filter((c: any) => c.hasInstall).length;
  const clearedCount   = enriched.filter((c: any) => c.remaining === 0 && c.count > 0).length;

  const filtered = useMemo(() => {
    let list = enriched;
    const q = search.toLowerCase();
    if (q) list = list.filter((c: any) => c.name?.toLowerCase().includes(q) || c.phone?.includes(q) || c.address?.toLowerCase().includes(q));
    if (tab === "debt")    list = list.filter((c: any) => c.hasDebt);
    if (tab === "install") list = list.filter((c: any) => c.hasInstall);
    if (tab === "paid")    list = list.filter((c: any) => c.remaining > 0);
    if (tab === "cleared") list = list.filter((c: any) => c.remaining === 0 && c.count > 0);
    return list.sort((a: any, b: any) => b.remaining - a.remaining);
  }, [enriched, search, tab]);

  const tabDefs = [
    { key: "all",     label: "الكل",         count: enriched.length,                                   icon: "👥" },
    { key: "debt",    label: "مديونات",       count: enriched.filter((c: any) => c.hasDebt).length,    icon: "⚠️" },
    { key: "install", label: "تقسيط",         count: installCount,                                      icon: "🗓" },
    { key: "paid",    label: "لسه فاضل",      count: totalDebtCount,                                    icon: "⏳" },
    { key: "cleared", label: "خلصوا حسابهم",  count: clearedCount,                                      icon: "✅" },
  ];

  if (selected) return (
    <CustomerDetail
      cust={selected} invoices={invoices} paymentLogs={paymentLogs} currency={currency} qc={qc}
      onBack={() => setSelected(null)}
      onEdit={(c: any) => { setEdit(c); setForm(c); setOpen(true); setSelected(null); }}
      onDelete={(id: string) => delMut.mutate(id)}
    />
  );

  return (
    <div className="p-4 max-w-5xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Users className="text-primary h-6 w-6" /> العملاء <Badge>{customers.length}</Badge>
        </h1>
        <Button onClick={() => { setEdit(null); setForm(emptyForm); setOpen(true); }}>
          <Plus className="h-4 w-4 ml-1" /> عميل جديد
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "إجمالي الديون",   val: fmt(totalDebt, currency), icon: TrendingDown, color: "text-red-500",    bg: "border-red-200" },
          { label: "عملاء عليهم دين", val: totalDebtCount,           icon: AlertCircle,  color: "text-orange-500", bg: "border-orange-200" },
          { label: "عملاء بالتقسيط", val: installCount,             icon: CreditCard,   color: "text-blue-500",   bg: "border-blue-200" },
          { label: "خلصوا حسابهم",   val: clearedCount,             icon: CheckCircle2, color: "text-green-500",  bg: "border-green-200" },
        ].map(s => (
          <Card key={s.label} className={`p-4 ${s.bg} border-r-4`}>
            <s.icon className={`h-5 w-5 ${s.color} mb-1`} />
            <div className={`text-2xl font-bold ${s.color}`}>{s.val}</div>
            <div className="text-xs text-muted-foreground">{s.label}</div>
          </Card>
        ))}
      </div>

      <div className="relative">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input className="pr-9" placeholder="ابحث بالاسم أو الرقم أو العنوان..." value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      <div className="flex gap-2 flex-wrap">
        {tabDefs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key as any)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-all ${tab === t.key ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}>
            {t.icon} {t.label} ({t.count})
          </button>
        ))}
      </div>

      <div className="grid gap-2">
        {filtered.length === 0 && <Card className="p-12 text-center text-muted-foreground">لا يوجد عملاء في هذا القسم</Card>}
        {filtered.map((c: any) => (
          <Card key={c.id} onClick={() => setSelected(c)}
            className={`p-4 cursor-pointer hover:shadow-md transition-all border-r-4 ${c.remaining > 0 ? "border-r-red-400" : c.count > 0 ? "border-r-green-400" : "border-r-muted"}`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`rounded-full p-2.5 shrink-0 ${c.remaining > 0 ? "bg-red-100 text-red-600" : "bg-green-100 text-green-600"}`}>
                  <User className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold truncate">{c.name}</div>
                  <div className="text-sm text-muted-foreground flex flex-wrap gap-3 mt-0.5">
                    {c.phone    && <span className="flex items-center gap-1"><Phone className="h-3 w-3" />{c.phone}</span>}
                    {c.address  && <span className="flex items-center gap-1 truncate"><MapPin className="h-3 w-3" />{c.address}</span>}
                    {c.count > 0 && <span className="text-xs">{c.count} فاتورة</span>}
                    {c.logCount > 0 && (
                      <span className="text-xs flex items-center gap-0.5 text-green-600">
                        <History className="h-3 w-3" /> {c.logCount} دفعة
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0 flex-wrap">
                {c.remaining > 0 && (
                  <div className="text-right">
                    <div className="text-xs text-muted-foreground">الباقي عليه</div>
                    <div className="font-bold text-red-500 text-lg">{fmt(c.remaining, currency)}</div>
                  </div>
                )}
                {c.totalInvoices > 0 && (
                  <div className="text-right hidden sm:block">
                    <div className="text-xs text-muted-foreground">إجمالي الطلبات</div>
                    <div className="font-semibold">{fmt(c.totalInvoices, currency)}</div>
                  </div>
                )}
                <div className="flex gap-1 flex-wrap">
                  {c.hasDebt    && <Badge variant="destructive" className="text-xs">⚠️ دين</Badge>}
                  {c.hasInstall && <Badge className="bg-blue-100 text-blue-700 text-xs">🗓 تقسيط</Badge>}
                  {c.remaining === 0 && c.count > 0 && <Badge className="bg-green-100 text-green-700 text-xs">✅ خلاص</Badge>}
                </div>
                <div className="flex gap-1" onClick={e => e.stopPropagation()}>
                  <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => { setEdit(c); setForm(c); setOpen(true); }}><Pencil className="h-3.5 w-3.5" /></Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => { if (confirm("حذف العميل؟")) delMut.mutate(c.id); }}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Dialog open={open} onOpenChange={o => { setOpen(o); if (!o) { setEdit(null); setForm(emptyForm); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{edit ? "✏️ تعديل عميل" : "➕ إضافة عميل جديد"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>الاسم *</Label><Input value={form.name} onChange={e => f("name", e.target.value)} placeholder="اسم العميل" autoFocus /></div>
            <div><Label>رقم الهاتف</Label><Input value={form.phone || ""} onChange={e => f("phone", e.target.value)} placeholder="01xxxxxxxxx" /></div>
            <div><Label>العنوان</Label><Input value={form.address || ""} onChange={e => f("address", e.target.value)} placeholder="عنوان العميل" /></div>
            <div>
              <Label>نوع الدفع الافتراضي</Label>
              <Select value={form.payment_type} onValueChange={v => f("payment_type", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">💵 كاش</SelectItem>
                  <SelectItem value="installment">🗓 تقسيط</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div><Label>ملاحظات</Label><Textarea value={form.notes || ""} onChange={e => f("notes", e.target.value)} placeholder="ملاحظات..." rows={2} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>إلغاء</Button>
            <Button onClick={() => { if (!form.name) { toast.error("الاسم مطلوب"); return; } saveMut.mutate({ form, editId: edit?.id }); }} disabled={saveMut.isPending}>
              {edit ? "حفظ التعديل" : "إضافة"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
