import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Printer, ArrowRight, Phone, MapPin, Calendar, User, Receipt, DollarSign,
  CheckCircle2, AlertCircle, CreditCard, Banknote, ArrowLeftRight, Clock,
  Pencil, Plus, Minus, History,
} from "lucide-react";
import { fmt, dateFmt } from "@/lib/format";
import { logAudit } from "@/lib/auditLog";
import { useStoreSettings } from "@/hooks/useStore";
import {
  getInvoiceBundle, recordPayment, updateInvoiceOffline, updateInvoiceItems,
  getCachedTable, localId,
} from "@/lib/offlineDb";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { printReceiptNative } from "@/lib/receipt";
import { isNative } from "@/lib/native";

export const Route = createFileRoute("/invoices/$id")({
  component: InvoiceDetail,
  validateSearch: (s: Record<string, unknown>) => ({ print: s.print ? 1 : 0 }),
});

const methodLabel: Record<string, { label: string; icon: any; color: string }> = {
  cash:        { label: "نقدي",    icon: Banknote,       color: "text-green-600" },
  card:        { label: "بطاقة",   icon: CreditCard,     color: "text-blue-600" },
  transfer:    { label: "تحويل",   icon: ArrowLeftRight, color: "text-purple-600" },
  installment: { label: "تقسيط",   icon: Calendar,       color: "text-amber-600" },
  debt:        { label: "مديونية", icon: AlertCircle,    color: "text-red-600" },
};

function InvoiceDetail() {
  const { id } = Route.useParams();
  const { print } = Route.useSearch();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data: store } = useStoreSettings();
  const [payModal, setPayModal] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [editModal, setEditModal] = useState(false);
  // نوع الورق: حراري 80 / حراري 58 / A4 (بيتحفظ على الجهاز)
  const [paper, setPaperState] = useState<string>(() => {
    try { return localStorage.getItem("receipt_paper") || "thermal80"; } catch { return "thermal80"; }
  });
  const setPaper = (v: string) => { setPaperState(v); try { localStorage.setItem("receipt_paper", v); } catch {} };

  const { data, refetch } = useQuery({
    queryKey: ["invoice", id],
    networkMode: "always",
    queryFn: () => getInvoiceBundle(id),
    staleTime: 0,
  });

  const payMut = useMutation({
    mutationFn: ({ amount }: { amount: number }) => recordPayment(id, amount),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["invoice", id] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["payment_logs"] });
      logAudit({
        entity: "payment", entityId: id, action: "payment",
        summary: `سداد ${fmt(vars.amount, store?.currency || "ج.م")} لفاتورة #${data?.inv?.invoice_number}`,
      });
      refetch();
      toast.success("✅ تم تسجيل الدفعة");
      setPayModal(false); setPayAmount("");
    },
  });

  const doPrint = async () => {
    if (!data?.inv) return;
    const cur = store?.currency || "ج.م";
    if (isNative() && paper === "a4") {
      try { const { HPNative } = await import("@/lib/native"); const { buildA4Html } = await import("@/lib/a4Invoice"); await HPNative.printHtml({ html: buildA4Html(data.inv, data.items, store, cur), job: "Invoice " + (data.inv.invoice_number ?? "") }); }
      catch (e: any) { toast.error("فشلت الطباعة: " + (e?.message || e)); }
      return;
    }
    if (isNative()) {
      try {
        const ok = await printReceiptNative(data.inv, data.items, store, cur, paper === "thermal58" ? "58" : paper === "a4" ? "a4" : "80");
        if (ok) return;
        toast.error("اختار الطابعة الأول من الإعدادات > الطابعة");
        return;
      } catch (e: any) {
        toast.error("فشلت الطباعة: " + (e?.message || e));
        return;
      }
    }
    window.print();
  };

  useEffect(() => {
    if (print && data?.inv) setTimeout(() => { doPrint(); }, 400);
  }, [print, data]);

  if (!data?.inv) return <div className="p-8 text-center text-muted-foreground">جاري التحميل...</div>;

  const { inv, items } = data;
  const currency = store?.currency || "ج.م";
  const totalQty = items.reduce((s: number, it: any) => s + Number(it.quantity), 0);
  const remaining = Math.max(0, Number(inv.total) - Number(inv.paid));
  const isPaid = remaining === 0;
  const method = methodLabel[inv.payment_method] || { label: inv.payment_method, icon: Receipt, color: "text-muted-foreground" };
  const MethodIcon = method.icon;

  return (
    <div className="p-3 max-w-3xl mx-auto">
      {/* Action bar */}
      <div className="flex justify-between items-center mb-4 no-print gap-2 flex-wrap">
        <Button variant="outline" onClick={() => nav({ to: "/invoices" })}>
          <ArrowRight className="h-4 w-4 ml-1" /> رجوع
        </Button>
        <div className="flex gap-2 flex-wrap">
          {remaining > 0 && (
            <Button variant="outline" className="text-green-600 border-green-300 hover:bg-green-50"
              onClick={() => { setPayAmount(String(remaining)); setPayModal(true); }}>
              <DollarSign className="h-4 w-4 ml-1" /> تسجيل دفعة
            </Button>
          )}
          <Button variant="outline" onClick={() => setEditModal(true)}>
            <Pencil className="h-4 w-4 ml-1" /> تعديل الفاتورة
          </Button>
          <Select value={paper} onValueChange={setPaper}>
            <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="thermal80">حراري 80mm</SelectItem>
              <SelectItem value="thermal58">حراري 58mm</SelectItem>
              <SelectItem value="a4">ورق A4</SelectItem>
            </SelectContent>
          </Select>
          <Button onClick={() => doPrint()} className="shadow-md">
            <Printer className="h-4 w-4 ml-1" /> طباعة الفاتورة
          </Button>
        </div>
      </div>

      {/* Status bar */}
      <div className={`mb-4 rounded-xl p-3 flex items-center gap-3 no-print ${isPaid ? "bg-green-50 dark:bg-green-950/40 border border-green-200" : "bg-red-50 dark:bg-red-950/40 border border-red-200"}`}>
        {isPaid
          ? <><CheckCircle2 className="h-5 w-5 text-green-600" /><span className="font-bold text-green-700">✅ الفاتورة مدفوعة بالكامل</span></>
          : <><AlertCircle className="h-5 w-5 text-red-600" /><span className="font-bold text-red-700">⚠️ الباقي: {fmt(remaining, currency)}</span><span className="text-sm text-muted-foreground mr-auto">المدفوع: {fmt(inv.paid, currency)}</span></>
        }
      </div>

      {/* PRINTABLE INVOICE */}
      {paper !== "a4" ? (
        <ThermalReceipt inv={inv} items={items} store={store} currency={currency} remaining={remaining}
          methodLabel={method.label} totalQty={totalQty} width={paper === "thermal58" ? 58 : 80} />
      ) : (
      <Card className="p-6 print-area shadow-lg border-0 print:shadow-none">

        {/* Header */}
        <div className="flex justify-between items-start border-b-2 border-primary pb-5 mb-5">
          <div className="text-right">
            <h1 className="text-3xl font-bold text-primary">{store?.store_name || "المحل"}</h1>
            <div className="text-sm text-muted-foreground space-y-1 mt-2">
              {store?.address && <div className="flex items-center gap-1 justify-end"><span>{store.address}</span><MapPin className="h-3 w-3" /></div>}
              {store?.phone && <div className="flex items-center gap-1 justify-end"><span>{store.phone}</span><Phone className="h-3 w-3" /></div>}
            </div>
          </div>
          <div className="text-center">
            <div className="bg-primary text-primary-foreground rounded-xl px-5 py-3 mb-2 shadow">
              <div className="text-xs font-medium opacity-80">فاتورة بيع</div>
              <div className="text-3xl font-black">#{inv.invoice_number}</div>
            </div>
            <div className="text-xs text-muted-foreground flex items-center gap-1 justify-center">
              <Calendar className="h-3 w-3" />{dateFmt(inv.created_at)}
            </div>
          </div>
        </div>

        {/* Customer + Payment info */}
        <div className="grid grid-cols-2 gap-4 mb-5 bg-secondary/20 rounded-xl p-4 text-sm">
          <div>
            <div className="text-xs text-muted-foreground mb-1 flex items-center gap-1"><User className="h-3 w-3" /> العميل</div>
            <div className="font-bold text-base">{inv.customer_name || "عميل نقدي"}</div>
            {inv.customer_phone && <div className="text-muted-foreground flex items-center gap-1 mt-1"><Phone className="h-3 w-3" />{inv.customer_phone}</div>}
          </div>
          <div>
            <div className="text-xs text-muted-foreground mb-1 flex items-center gap-1"><CreditCard className="h-3 w-3" /> طريقة الدفع</div>
            <div className={`font-bold flex items-center gap-1 ${method.color}`}>
              <MethodIcon className="h-4 w-4" />{method.label}
            </div>
            {inv.payment_method === "installment" && inv.installment_months && (
              <div className="text-muted-foreground text-xs mt-1">{inv.installment_months} شهر — قسط شهري: {fmt(inv.installment_monthly || 0, currency)}</div>
            )}
          </div>
        </div>

        {/* Items table */}
        <div className="mb-5">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-primary text-primary-foreground rounded-lg">
                <th className="text-right p-3 rounded-r-lg font-semibold">#</th>
                <th className="text-right p-3 font-semibold">المنتج</th>
                <th className="text-center p-3 font-semibold">الكمية</th>
                <th className="text-left p-3 font-semibold">السعر</th>
                <th className="text-left p-3 rounded-l-lg font-semibold">الإجمالي</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it: any, i: number) => (
                <tr key={it.id || i} className={`border-b ${i % 2 === 0 ? "bg-secondary/10" : ""}`}>
                  <td className="p-3 text-muted-foreground">{i + 1}</td>
                  <td className="p-3 font-medium">
                    {it.product_name}
                    {it.unit_label && <span className="text-xs text-muted-foreground font-normal"> ({it.unit_label})</span>}
                  </td>
                  <td className="p-3 text-center font-bold">{it.quantity}{it.unit ? " " + it.unit : ""}</td>
                  <td className="p-3 text-left text-muted-foreground">{fmt(it.unit_price, currency)}</td>
                  <td className="p-3 text-left font-bold">{fmt(it.total, currency)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 bg-secondary/20 font-bold">
                <td colSpan={2} className="p-3">الإجمالي</td>
                <td className="p-3 text-center">{items.length}</td>
                <td></td>
                <td className="p-3 text-left text-primary text-base">{fmt(inv.total, currency)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Totals summary */}
        <div className="flex justify-end mb-5">
          <div className="space-y-2 min-w-60 bg-secondary/20 rounded-xl p-4">
            {Number(inv.discount) > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">الخصم</span>
                <span className="text-green-600 font-semibold">- {fmt(inv.discount, currency)}</span>
              </div>
            )}
            {Number(inv.tax) > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">الضريبة</span>
                <span>{fmt(inv.tax, currency)}</span>
              </div>
            )}
            <div className="flex justify-between font-black text-xl border-t pt-2">
              <span>الإجمالي</span>
              <span className="text-primary">{fmt(inv.total, currency)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">المدفوع</span>
              <span className="text-green-600 font-bold">{fmt(inv.paid, currency)}</span>
            </div>
            {remaining > 0 && (
              <div className="flex justify-between font-bold text-base border-t pt-2">
                <span className="text-red-600">الباقي</span>
                <span className="text-red-600">{fmt(remaining, currency)}</span>
              </div>
            )}
            {remaining === 0 && (
              <div className="flex items-center gap-2 text-green-600 font-bold border-t pt-2">
                <CheckCircle2 className="h-4 w-4" /> مدفوع بالكامل ✓
              </div>
            )}
          </div>
        </div>

        {/* Payment logs */}
        <PaymentLogsSection invoiceId={id} currency={currency} />

        {/* Footer */}
        <div className="text-center text-sm text-muted-foreground border-t pt-4 mt-4 space-y-1">
          {store?.footer_note && <p className="font-medium">{store.footer_note}</p>}
          <p className="text-xs opacity-70">شكراً لتعاملكم معنا — الطباعة بتاريخ {new Date().toLocaleDateString("ar-EG-u-nu-latn")}</p>
          <p className="text-xs opacity-50 mt-1">
            💡 تريد تطبيقاً مثل هذا لمحلك؟ تواصل: <strong>01027003721</strong>
          </p>
        </div>
      </Card>
      )}

      {/* Payment Modal */}
      <Dialog open={payModal} onOpenChange={o => { setPayModal(o); if (!o) setPayAmount(""); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>💰 تسجيل دفعة — فاتورة #{inv.invoice_number}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="bg-muted rounded-lg p-3 space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">الإجمالي</span><span className="font-bold">{fmt(inv.total, currency)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">المدفوع</span><span className="text-green-600 font-bold">{fmt(inv.paid, currency)}</span></div>
              <div className="flex justify-between border-t pt-2 font-bold"><span className="text-red-600">الباقي</span><span className="text-red-600 text-lg">{fmt(remaining, currency)}</span></div>
            </div>
            <div>
              <Label className="mb-2 block">مبلغ الدفعة</Label>
              <Input type="number" value={payAmount} onChange={e => setPayAmount(e.target.value)} autoFocus placeholder="0" className="text-2xl font-bold text-center h-14" />
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[25, 50, 75, 100].map(pct => (
                <Button key={pct} variant="outline" size="sm" onClick={() => setPayAmount(String(Math.round(remaining * pct / 100)))}>
                  {pct}%
                </Button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setPayModal(false); setPayAmount(""); }}>إلغاء</Button>
            <Button className="bg-green-600 hover:bg-green-700" onClick={() => {
              const amt = Number(payAmount);
              if (!amt || amt <= 0) { toast.error("اكتب مبلغ صحيح"); return; }
              if (amt > remaining) { toast.error(`المبلغ أكبر من الباقي (${fmt(remaining, currency)})`); return; }
              payMut.mutate({ amount: amt });
            }} disabled={payMut.isPending}>
              ✓ تأكيد الدفع
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Modal */}
      <EditInvoiceModal
        open={editModal}
        inv={inv}
        items={items}
        currency={currency}
        onClose={() => setEditModal(false)}
        onSave={async (patch: any, newItems: any[]) => {
          await updateInvoiceOffline(id, patch);
          await updateInvoiceItems(id, newItems);
          await logAudit({
            entity: "invoice", entityId: id, action: "update",
            summary: `تعديل فاتورة #${inv?.invoice_number}`, before: inv, after: patch,
          });
          qc.invalidateQueries({ queryKey: ["invoice", id] });
          qc.invalidateQueries({ queryKey: ["invoices"] });
          refetch();
          toast.success("✅ تم حفظ التعديلات");
          setEditModal(false);
        }}
      />
    </div>
  );
}


// ─── الفاتورة الحرارية (رول 80mm / 58mm) ───────────────────────────────────────
function ThermalReceipt({ inv, items, store, currency, remaining, methodLabel, totalQty, width }: any) {
  const px = width === 58 ? 205 : 283; // عرض المعاينة على الشاشة
  const small = width === 58;
  const dash = <div style={{ borderTop: "1px dashed #000", margin: "6px 0" }} />;
  const row = (l: any, r: any, bold = false, size?: number) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 6, fontWeight: bold ? 800 : 500, fontSize: size }}>
      <span>{l}</span><span>{r}</span>
    </div>
  );
  return (
    <div className="mx-auto">
      <style>{`@media print { @page { size: ${width}mm auto; margin: 0 } .thermal-receipt { width: ${width - 4}mm !important; padding: 2mm !important; } }`}</style>
      <div className="print-area thermal-receipt bg-white text-black shadow-lg mx-auto"
        style={{ width: px, padding: 10, fontFamily: "Tahoma, Arial, sans-serif", fontSize: small ? 11 : 12.5, lineHeight: 1.4, direction: "rtl", color: "#000" }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: small ? 15 : 18, fontWeight: 900 }}>{store?.store_name || "المحل"}</div>
          {store?.address && <div>{store.address}</div>}
          {store?.phone && <div dir="ltr">{store.phone}</div>}
        </div>
        {dash}
        {row("فاتورة رقم", `#${inv.invoice_number}`, true)}
        {row("التاريخ", dateFmt(inv.created_at))}
        {row("العميل", inv.customer_name || "عميل نقدي")}
        {row("الدفع", methodLabel)}
        {dash}
        {items.map((it: any, i: number) => (
          <div key={it.id || i} style={{ marginBottom: 5 }}>
            <div style={{ fontWeight: 800 }}>
              {it.product_name}{it.unit_label ? ` (${it.unit_label})` : ""}
            </div>
            {row(`${it.quantity}${it.unit ? " " + it.unit : ""} × ${fmt(it.unit_price, currency)}`, fmt(it.total, currency))}
          </div>
        ))}
        {dash}
        {row("عدد البنود", items.length)}
        {Number(inv.discount) > 0 && row("الخصم", `- ${fmt(inv.discount, currency)}`)}
        {Number(inv.tax) > 0 && row("الضريبة", fmt(inv.tax, currency))}
        {row("الإجمالي", fmt(inv.total, currency), true, small ? 14 : 16)}
        {row("المدفوع", fmt(inv.paid, currency))}
        {remaining > 0 && row("الباقي", fmt(remaining, currency), true)}
        {dash}
        <div style={{ textAlign: "center" }}>
          {store?.footer_note && <div style={{ fontWeight: 700 }}>{store.footer_note}</div>}
          {!String(store?.footer_note || "").replace(/[\u064B-\u0652]/g, "").includes("شكرا") && <div>شكراً لزيارتكم</div>}
        </div>
      </div>
    </div>
  );
}

// ─── Payment Logs Section ────────────────────────────────────────────────────
function PaymentLogsSection({ invoiceId, currency }: { invoiceId: string; currency: string }) {
  const { data: logs = [] } = useQuery({
    queryKey: ["payment_logs", invoiceId],
    queryFn: async () => {
      const all = await getCachedTable<any>("payment_logs");
      return all.filter((l: any) => l.invoice_id === invoiceId)
        .sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    },
    staleTime: 0,
    networkMode: "always",
  });

  if (!logs.length) return null;

  return (
    <div className="mb-5 no-print">
      <div className="font-bold text-sm mb-2 flex items-center gap-2 text-green-700 dark:text-green-400">
        <History className="h-4 w-4" /> سجل الدفعات ({logs.length})
      </div>
      <div className="space-y-1">
        {(logs as any[]).map((log: any, i: number) => (
          <div key={log.id} className="flex justify-between items-center bg-green-50 dark:bg-green-950/30 border border-green-100 dark:border-green-900 rounded-lg px-3 py-2 text-sm">
            <div className="text-muted-foreground">
              <span className="font-semibold text-green-600 ml-2">دفعة {i + 1}</span>
              {new Date(log.created_at).toLocaleString("ar-EG-u-nu-latn", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
              {log.note && <span className="italic mr-2">{log.note}</span>}
            </div>
            <span className="font-bold text-green-600">{fmt(log.amount, currency)}</span>
          </div>
        ))}
        <div className="flex justify-between font-bold text-sm pt-1 border-t">
          <span>إجمالي الدفعات</span>
          <span className="text-green-600">{fmt((logs as any[]).reduce((s: number, l: any) => s + Number(l.amount), 0), currency)}</span>
        </div>
      </div>
    </div>
  );
}

// ─── Edit Invoice Modal ───────────────────────────────────────────────────────
function EditInvoiceModal({ open, inv, items, currency, onClose, onSave }: any) {
  const [form, setForm] = useState<any>({});
  const [editItems, setEditItems] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && inv) {
      setForm({
        customer_name: inv.customer_name || "",
        customer_phone: inv.customer_phone || "",
        payment_method: inv.payment_method || "cash",
        discount: inv.discount || 0,
        paid: inv.paid || 0,
        installment_months: inv.installment_months || "",
      });
      setEditItems(items.map((it: any) => ({ ...it })));
    }
  }, [open, inv, items]);

  const f = (k: string, v: any) => setForm((p: any) => ({ ...p, [k]: v }));

  const updateItem = (idx: number, k: string, v: any) => {
    setEditItems(prev => prev.map((it, i) => {
      if (i !== idx) return it;
      const next = { ...it, [k]: v };
      if (k === "quantity" || k === "unit_price")
        next.total = Number(next.quantity || 0) * Number(next.unit_price || 0);
      return next;
    }));
  };

  const addItem = () => setEditItems(p => [...p, { id: localId("item"), product_name: "", quantity: 1, unit_price: 0, total: 0 }]);
  const removeItem = (idx: number) => { if (editItems.length > 1) setEditItems(p => p.filter((_, i) => i !== idx)); };

  const subtotal = editItems.reduce((s, it) => s + Number(it.total), 0);
  const discount = Number(form.discount || 0);
  const newTotal = Math.max(0, subtotal - discount);
  const newRemaining = Math.max(0, newTotal - Number(form.paid || 0));

  const save = async () => {
    if (!editItems.some(it => it.product_name?.trim())) { toast.error("أضف صنفاً واحداً على الأقل"); return; }
    setSaving(true);
    try {
      await onSave(
        { ...form, subtotal, total: newTotal, paid: Number(form.paid || 0) },
        editItems.filter(it => it.product_name?.trim()),
      );
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="h-5 w-5" /> تعديل فاتورة #{inv?.invoice_number}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Customer + payment */}
          <div className="grid grid-cols-2 gap-3">
            <div><Label className="mb-1 block">اسم العميل</Label>
              <Input value={form.customer_name || ""} onChange={e => f("customer_name", e.target.value)} /></div>
            <div><Label className="mb-1 block">رقم الهاتف</Label>
              <Input value={form.customer_phone || ""} onChange={e => f("customer_phone", e.target.value)} /></div>
            <div>
              <Label className="mb-1 block">طريقة الدفع</Label>
              <Select value={form.payment_method} onValueChange={v => f("payment_method", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">💵 نقدي</SelectItem>
                  <SelectItem value="card">💳 بطاقة</SelectItem>
                  <SelectItem value="transfer">📲 تحويل</SelectItem>
                  <SelectItem value="installment">🗓 تقسيط</SelectItem>
                  <SelectItem value="debt">⚠️ مديونية</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div><Label className="mb-1 block">الخصم</Label>
              <Input type="number" value={form.discount || 0} onChange={e => f("discount", e.target.value)} /></div>
            <div><Label className="mb-1 block">المبلغ المدفوع</Label>
              <Input type="number" value={form.paid || 0} onChange={e => f("paid", e.target.value)} /></div>
            {form.payment_method === "installment" && (
              <div><Label className="mb-1 block">عدد أشهر التقسيط</Label>
                <Input type="number" value={form.installment_months || ""} onChange={e => f("installment_months", e.target.value)} /></div>
            )}
          </div>

          {/* Items */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <Label>الأصناف</Label>
              <Button variant="outline" size="sm" onClick={addItem}><Plus className="h-3.5 w-3.5 ml-1" /> إضافة صنف</Button>
            </div>
            <div className="space-y-1.5">
              <div className="grid grid-cols-12 gap-1 text-xs text-muted-foreground px-2">
                <div className="col-span-5">اسم الصنف</div>
                <div className="col-span-2 text-center">الكمية</div>
                <div className="col-span-3 text-center">السعر</div>
                <div className="col-span-1 text-center">الإجمالي</div>
                <div className="col-span-1"></div>
              </div>
              {editItems.map((it, idx) => (
                <div key={it.id || idx} className="grid grid-cols-12 gap-1.5 items-center bg-muted/30 rounded-lg p-2">
                  <div className="col-span-5">
                    <Input placeholder="اسم المنتج" value={it.product_name}
                      onChange={e => updateItem(idx, "product_name", e.target.value)} className="text-sm" />
                  </div>
                  <div className="col-span-2">
                    <Input type="number" min="0.01" step="any" value={it.quantity}
                      onChange={e => updateItem(idx, "quantity", e.target.value)} className="text-sm text-center" />
                  </div>
                  <div className="col-span-3">
                    <Input type="number" min="0" value={it.unit_price}
                      onChange={e => updateItem(idx, "unit_price", e.target.value)} className="text-sm text-center" />
                  </div>
                  <div className="col-span-1 text-center text-xs font-bold text-primary">{fmt(it.total, currency)}</div>
                  <div className="col-span-1 flex justify-center">
                    <button onClick={() => removeItem(idx)} className="text-muted-foreground hover:text-destructive transition-colors">
                      <Minus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Totals preview */}
          <div className="bg-muted/40 rounded-lg p-3 space-y-1.5 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">المجموع قبل الخصم</span><span className="font-bold">{fmt(subtotal, currency)}</span></div>
            {discount > 0 && <div className="flex justify-between"><span className="text-muted-foreground">الخصم</span><span className="text-green-600 font-semibold">- {fmt(discount, currency)}</span></div>}
            <div className="flex justify-between border-t pt-1 font-black text-base"><span>الإجمالي الجديد</span><span className="text-primary">{fmt(newTotal, currency)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">المدفوع</span><span className="text-green-600 font-bold">{fmt(form.paid || 0, currency)}</span></div>
            <div className="flex justify-between border-t pt-1 font-bold">
              <span className={newRemaining > 0 ? "text-destructive" : "text-green-600"}>الباقي</span>
              <span className={newRemaining > 0 ? "text-destructive" : "text-green-600"}>{fmt(newRemaining, currency)}</span>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button onClick={save} disabled={saving}>{saving ? "جاري الحفظ..." : "💾 حفظ التعديلات"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
