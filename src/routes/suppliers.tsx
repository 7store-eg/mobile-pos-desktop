import { createFileRoute } from "@tanstack/react-router";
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
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { fmt } from "@/lib/format";
import { logAudit } from "@/lib/auditLog";
import { useStoreSettings } from "@/hooks/useStore";
import {
  getSuppliers, saveSupplier, deleteSupplier,
  getPurchases, getPurchaseItemsAll, getSupplierPaymentLogs,
  createPurchaseInvoice, recordSupplierPayment, deletePurchaseOffline,
  createPurchaseReturn, getPurchaseReturns, deletePurchaseReturnOffline,
  getCachedTable, getProducts, saveProductOffline,
  getCategories, addCategory, getUnits, addUnit,
} from "@/lib/offlineDb";
import {
  Plus, Search, Truck, Phone, MapPin, ChevronLeft,
  Trash2, Pencil, TrendingDown, Wallet, Receipt,
  History, ChevronDown, ChevronUp, PlusCircle, Minus,
  ArrowUpCircle, CalendarDays, CheckCircle2, AlertCircle, Users,
  Undo2, Sparkles,
} from "lucide-react";

export const Route = createFileRoute("/suppliers")({ component: SuppliersPage });

const emptyForm = { name: "", phone: "", address: "", notes: "" };

function useSupplierStats(supplier: any, purchases: any[]) {
  return useMemo(() => {
    const list = purchases
      .filter((p: any) => !p.deleted_at && (
        p.supplier_name?.trim().toLowerCase() === supplier.name?.trim().toLowerCase() ||
        (supplier.phone && p.supplier_phone && p.supplier_phone === supplier.phone)
      ))
      .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const totalPurchases = list.reduce((s: number, p: any) => s + Number(p.total), 0);
    const totalPaid = list.reduce((s: number, p: any) => s + Number(p.paid), 0);
    const remaining = Math.max(0, totalPurchases - totalPaid); // نحن مدينون بيه للمورد
    const unpaid = list.filter((p: any) => Math.max(0, Number(p.total) - Number(p.paid)) > 0);
    const paid = list.filter((p: any) => Math.max(0, Number(p.total) - Number(p.paid)) === 0);
    return { list, totalPurchases, totalPaid, remaining, unpaid, paid };
  }, [supplier, purchases]);
}

// ─── NEW PURCHASE INVOICE MODAL ──────────────────────────────────────────────
const emptyNewProduct = () => ({ category: "", unit: "", sell_price: "", min_stock: 5, barcode: "" });

function PurchaseModal({ supplier, open, onClose, currency, onSuccess }: any) {
  const emptyItem = () => ({
    id: `it_${Date.now()}_${Math.random()}`, product_name: "", quantity: 1, unit_price: 0, total: 0, product_id: null,
    size: "", color: "", newProductOpen: false, newProduct: emptyNewProduct(),
  });
  const [items, setItems] = useState([emptyItem()]);
  const [invDate, setInvDate] = useState(new Date().toISOString().slice(0, 10));
  const [paidAmt, setPaidAmt] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const { data: products = [] } = useQuery({ queryKey: ["products"], queryFn: getProducts, staleTime: 0, enabled: open });
  const { data: categories = [] } = useQuery({ queryKey: ["categories"], queryFn: getCategories, staleTime: 0, enabled: open });
  const { data: units = [] } = useQuery({ queryKey: ["units"], queryFn: getUnits, staleTime: 0, enabled: open });

  const totalAmt = items.reduce((s, it) => s + Number(it.total), 0);

  function matchProduct(name: string) {
    const q = name.trim().toLowerCase();
    if (!q) return null;
    return products.find((p: any) => p.name.trim().toLowerCase() === q) || null;
  }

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
  function updateNewProduct(idx: number, field: string, val: any) {
    setItems(prev => prev.map((it, i) => i !== idx ? it : { ...it, newProduct: { ...it.newProduct, [field]: val } }));
  }
  function addItem() { setItems(p => [...p, emptyItem()]); }
  function removeItem(idx: number) { if (items.length > 1) setItems(p => p.filter((_, i) => i !== idx)); }

  async function save() {
    if (!items.some(it => it.product_name.trim())) { toast.error("أضف صنف واحد على الأقل"); return; }
    setSaving(true);
    try {
      let productsNow = await getCachedTable<any>("products");
      const validItems = [];
      for (const it of items) {
        if (!it.product_name.trim()) continue;
        const q = it.product_name.trim().toLowerCase();
        let match = productsNow.find((p: any) => p.name.trim().toLowerCase() === q);

        // منتج جديد لسه مش موجود — يتضاف تلقائي بنفس بيانات المنتج اللي دخلها المستخدم
        if (!match) {
          const np = it.newProduct || emptyNewProduct();
          const created = await saveProductOffline({
            name: it.product_name.trim(),
            sku: null,
            category: np.category || null,
            unit: np.unit || null,
            barcode: np.barcode || null,
            cost_price: Number(it.unit_price) || 0,
            sell_price: np.sell_price !== "" ? Number(np.sell_price) : Number(it.unit_price) || 0,
            min_stock: Number(np.min_stock) || 5,
            stock: 0, // المخزون هيتزود تلقائي من فاتورة الشراء دي
            has_variants: !!(it.size?.trim() || it.color?.trim()),
            variants: [],
          });
          if (np.category) await addCategory(np.category);
          if (np.unit) await addUnit(np.unit);
          match = created;
          productsNow = [created, ...productsNow];
        }

        const hasVariant = !!(it.size?.trim() || it.color?.trim());
        if (match.has_variants && !hasVariant) {
          toast.error(`"${match.name}" له مقاسات/ألوان — اكتب المقاس واللون`);
          setSaving(false);
          return;
        }
        validItems.push({
          product_name: it.product_name,
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
          total: Number(it.total),
          product_id: match.id,
          variant: hasVariant ? { size: it.size?.trim() || "", color: it.color?.trim() || "" } : undefined,
        });
      }
      const paid = Math.min(totalAmt, Math.max(0, Number(paidAmt) || 0));
      const pur = await createPurchaseInvoice({
        supplier_name: supplier.name,
        supplier_phone: supplier.phone || null,
        total: totalAmt, paid,
        notes,
        created_at: new Date(invDate).toISOString(),
      }, validItems, productsNow);
      await logAudit({
        entity: "purchase", entityId: pur.id, action: "create",
        summary: `فاتورة شراء #${pur.purchase_number} من ${supplier.name} بقيمة ${fmt(totalAmt, currency)}`,
        after: pur,
      });
      toast.success("تم تسجيل فاتورة الشراء وتحديث المخزون");
      onSuccess(); onClose();
      setItems([emptyItem()]); setInvDate(new Date().toISOString().slice(0, 10));
      setPaidAmt(""); setNotes("");
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-blue-500" />
            فاتورة شراء جديدة — {supplier?.name}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label className="mb-1 block">تاريخ الفاتورة</Label>
            <Input type="date" value={invDate} onChange={e => setInvDate(e.target.value)} />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <Label>الأصناف المشتراة</Label>
              <Button variant="outline" size="sm" onClick={addItem}>
                <PlusCircle className="h-3.5 w-3.5 ml-1" /> إضافة صنف
              </Button>
            </div>
            <div className="space-y-1.5">
              <div className="grid grid-cols-12 gap-1 text-xs text-muted-foreground px-2">
                <div className="col-span-5">اسم الصنف (لو مش موجود في المنتجات هيتضاف تلقائي)</div>
                <div className="col-span-2 text-center">الكمية</div>
                <div className="col-span-3 text-center">سعر الشراء</div>
                <div className="col-span-1 text-center">الإجمالي</div>
                <div className="col-span-1"></div>
              </div>
              {items.map((it, idx) => {
                const match = matchProduct(it.product_name);
                const isNew = it.product_name.trim() && !match;
                return (
                  <div key={it.id} className="rounded-lg bg-muted/30 p-2 space-y-1.5">
                    <div className="grid grid-cols-12 gap-1.5 items-center">
                      <div className="col-span-5">
                        <Input placeholder="اسم الصنف" value={it.product_name}
                          onChange={e => updateItem(idx, "product_name", e.target.value)} className="text-sm" />
                        {match && (
                          <div className="text-[10px] text-green-600 flex items-center gap-1 mt-0.5">
                            <CheckCircle2 className="h-2.5 w-2.5" /> منتج موجود{match.has_variants ? " — اكتب المقاس واللون" : ""}
                          </div>
                        )}
                        {isNew && (
                          <button type="button" onClick={() => updateItem(idx, "newProductOpen", !it.newProductOpen)}
                            className="text-[10px] text-amber-600 flex items-center gap-1 mt-0.5 hover:underline">
                            <Sparkles className="h-2.5 w-2.5" /> منتج جديد — {it.newProductOpen ? "اخفاء التفاصيل" : "أضف تفاصيله (اختياري)"}
                          </button>
                        )}
                      </div>
                      <div className="col-span-2">
                        <Input type="number" min="1" step="1" value={it.quantity}
                          onChange={e => updateItem(idx, "quantity", e.target.value)} className="text-sm text-center" />
                      </div>
                      <div className="col-span-3">
                        <Input type="number" min="0" value={it.unit_price}
                          onChange={e => updateItem(idx, "unit_price", e.target.value)} className="text-sm text-center" />
                      </div>
                      <div className="col-span-1 text-center text-xs font-bold text-primary">{fmt(it.total, currency)}</div>
                      <div className="col-span-1 flex justify-center">
                        <button onClick={() => removeItem(idx)} className="text-muted-foreground hover:text-red-500 transition-colors">
                          <Minus className="h-4 w-4" />
                        </button>
                      </div>
                    </div>


                    {/* تفاصيل المنتج الجديد — نفس الخانات اللي في صفحة المنتجات */}
                    {isNew && it.newProductOpen && (
                      <div className="border-t pt-2 grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-[10px]">الفئة</Label>
                          <Input list={`cats-${it.id}`} value={it.newProduct.category}
                            onChange={e => updateNewProduct(idx, "category", e.target.value)} className="h-8 text-sm" placeholder="اختياري" />
                          <datalist id={`cats-${it.id}`}>{categories.map((c: string) => <option key={c} value={c} />)}</datalist>
                        </div>
                        <div>
                          <Label className="text-[10px]">وحدة البيع</Label>
                          <Input list={`units-${it.id}`} value={it.newProduct.unit}
                            onChange={e => updateNewProduct(idx, "unit", e.target.value)} className="h-8 text-sm" placeholder="قطعة، شيكارة..." />
                          <datalist id={`units-${it.id}`}>{units.map((u: string) => <option key={u} value={u} />)}</datalist>
                        </div>
                        <div>
                          <Label className="text-[10px]">سعر البيع (فاضي = نفس سعر الشراء)</Label>
                          <Input type="number" value={it.newProduct.sell_price}
                            onChange={e => updateNewProduct(idx, "sell_price", e.target.value)} className="h-8 text-sm" />
                        </div>
                        <div>
                          <Label className="text-[10px]">حد التنبيه</Label>
                          <Input type="number" value={it.newProduct.min_stock}
                            onChange={e => updateNewProduct(idx, "min_stock", e.target.value)} className="h-8 text-sm" />
                        </div>
                        <div className="col-span-2">
                          <Label className="text-[10px]">الباركود</Label>
                          <Input value={it.newProduct.barcode}
                            onChange={e => updateNewProduct(idx, "barcode", e.target.value)} className="h-8 text-sm" />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-muted/40 rounded-lg p-3 space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">الإجمالي</span>
              <span className="font-bold text-lg">{fmt(totalAmt, currency)}</span>
            </div>
            <div>
              <Label className="mb-1 block text-sm">المبلغ المدفوع للمورد الآن (اتركه فاضي لو مدفعتش حاجة)</Label>
              <Input type="number" min="0" max={totalAmt} placeholder={`0 — ${fmt(totalAmt, currency)}`}
                value={paidAmt} onChange={e => setPaidAmt(e.target.value)} />
            </div>
            {totalAmt > 0 && (
              <div className="flex justify-between text-sm border-t pt-2">
                <span className="text-muted-foreground">الباقي للمورد</span>
                <span className={`font-bold ${totalAmt - Number(paidAmt || 0) > 0 ? "text-red-500" : "text-green-600"}`}>
                  {fmt(Math.max(0, totalAmt - Number(paidAmt || 0)), currency)}
                </span>
              </div>
            )}
          </div>

          <div>
            <Label className="mb-1 block">ملاحظات (اختياري)</Label>
            <Textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>إلغاء</Button>
          <Button className="bg-blue-600 hover:bg-blue-700" onClick={save} disabled={saving}>
            {saving ? "جاري الحفظ..." : "حفظ الفاتورة وتحديث المخزون"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── PAYMENT LOG SECTION ─────────────────────────────────────────────────────
function SupplierPaymentLog({ supplier, logs, currency }: any) {
  const [expanded, setExpanded] = useState(false);
  const filtered = useMemo(() =>
    logs.filter((l: any) =>
      l.supplier_name?.trim().toLowerCase() === supplier.name?.trim().toLowerCase() ||
      (supplier.phone && l.supplier_phone && l.supplier_phone === supplier.phone),
    ).sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [logs, supplier],
  );
  if (filtered.length === 0) return null;
  const total = filtered.reduce((s: number, l: any) => s + Number(l.amount), 0);

  return (
    <Card className="overflow-hidden border-blue-200">
      <button className="w-full p-3 flex items-center justify-between bg-blue-50 dark:bg-blue-950 hover:bg-blue-100 transition-colors"
        onClick={() => setExpanded(e => !e)}>
        <div className="flex items-center gap-2 font-bold text-blue-700">
          <History className="h-4 w-4" /> سجل السداد للمورد
          <Badge className="bg-blue-600 text-white text-xs">{filtered.length} دفعة</Badge>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold text-blue-600">إجمالي: {fmt(total, currency)}</span>
          {expanded ? <ChevronUp className="h-4 w-4 text-blue-600" /> : <ChevronDown className="h-4 w-4 text-blue-600" />}
        </div>
      </button>
      {expanded && (
        <div className="divide-y">
          {filtered.map((log: any) => (
            <div key={log.id} className="p-3 flex items-center justify-between hover:bg-muted/20 text-sm">
              <div className="flex items-center gap-3">
                <div className="bg-blue-100 text-blue-600 rounded-full p-1.5"><ArrowUpCircle className="h-3.5 w-3.5" /></div>
                <div>
                  <div className="font-semibold text-blue-700">{fmt(log.amount, currency)}</div>
                  <div className="text-xs text-muted-foreground flex gap-2">
                    <span className="flex items-center gap-1">
                      <CalendarDays className="h-3 w-3" />
                      {new Date(log.created_at).toLocaleDateString("ar-EG-u-nu-latn", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </span>
                    {log.purchase_number && <span className="text-primary">فاتورة شراء #{log.purchase_number}</span>}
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

// ─── RETURN TO SUPPLIER MODAL (مرتجع شراء) ───────────────────────────────────
function ReturnToSupplierModal({ purchase, open, onClose, currency, onSuccess }: any) {
  const [items, setItems] = useState<any[]>([]);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    if (!purchase) return;
    const allItems = await getPurchaseItemsAll();
    const mine = allItems.filter((it: any) => it.purchase_id === purchase.id);
    setItems(mine.map((it: any) => ({ ...it, return_qty: 0 })));
  };

  // Load items whenever the target purchase changes
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  if (purchase && loadedFor !== purchase.id && open) {
    setLoadedFor(purchase.id);
    load();
  }

  const total = items.reduce((s, it) => s + Number(it.return_qty || 0) * Number(it.unit_price), 0);

  async function save() {
    const chosen = items.filter(it => Number(it.return_qty) > 0).map(it => ({
      product_id: it.product_id, product_name: it.product_name, variant: it.variant,
      quantity: Number(it.return_qty), unit_price: Number(it.unit_price), reason,
    }));
    if (chosen.length === 0) { toast.error("اختر كمية للإرجاع من صنف واحد على الأقل"); return; }
    setSaving(true);
    try {
      const ret = await createPurchaseReturn(purchase, chosen);
      await logAudit({
        entity: "return", entityId: ret.id, action: "return",
        summary: `مرتجع شراء #${ret.return_number} لفاتورة شراء #${purchase.purchase_number} - ${purchase.supplier_name} بقيمة ${fmt(total, currency)}`,
        after: ret,
      });
      toast.success("تم تسجيل المرتجع وتحديث المخزون وحساب المورد");
      onSuccess(); onClose(); setReason(""); setLoadedFor(null);
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) { onClose(); setLoadedFor(null); } }}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Undo2 className="h-5 w-5 text-amber-500" /> استرجاع بضاعة للمورد — فاتورة شراء #{purchase?.purchase_number}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          {items.length === 0 && <div className="text-sm text-muted-foreground text-center py-4">لا توجد أصناف مسجلة على هذه الفاتورة</div>}
          {items.map((it, idx) => (
            <div key={it.id} className="flex items-center gap-2 bg-muted/30 rounded-lg p-2">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">{it.product_name}</div>
                <div className="text-xs text-muted-foreground">اشتريت: {it.quantity} × {fmt(it.unit_price, currency)}</div>
              </div>
              <Input type="number" min="0" max={it.quantity} value={it.return_qty}
                onChange={e => setItems(prev => prev.map((x, i) => i === idx ? { ...x, return_qty: e.target.value } : x))}
                className="w-20 text-center" placeholder="0" />
            </div>
          ))}
          <div>
            <Label className="mb-1 block">سبب الإرجاع</Label>
            <Textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} placeholder="بضاعة تالفة، مخالفة للمواصفات..." />
          </div>
          <div className="bg-muted/40 rounded-lg p-3 flex justify-between text-sm font-bold">
            <span>إجمالي المرتجع (يُخصم من حساب المورد)</span>
            <span className="text-amber-600">{fmt(total, currency)}</span>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => { onClose(); setLoadedFor(null); }}>إلغاء</Button>
          <Button className="bg-amber-600 hover:bg-amber-700" onClick={save} disabled={saving || total === 0}>
            {saving ? "جاري الحفظ..." : "تأكيد الاسترجاع"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── DETAIL VIEW ─────────────────────────────────────────────────────────────
function SupplierDetail({ supplier, onBack, onEdit, onDelete, purchases, paymentLogs, currency, qc }: any) {
  const stats = useSupplierStats(supplier, purchases);
  const [payModal, setPayModal] = useState<any>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payNote, setPayNote] = useState("");
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [returnModal, setReturnModal] = useState<any>(null);
  const [tab, setTab] = useState<"all" | "unpaid" | "paid">("all");

  const { data: purchaseReturns = [] } = useQuery({ queryKey: ["purchase_returns"], queryFn: getPurchaseReturns, staleTime: 0 });
  const myReturns = purchaseReturns.filter((r: any) =>
    r.supplier_name?.trim().toLowerCase() === supplier.name?.trim().toLowerCase() ||
    (supplier.phone && r.supplier_phone && r.supplier_phone === supplier.phone));

  const delReturnMut = useMutation({
    mutationFn: (id: string) => deletePurchaseReturnOffline(id),
    onSuccess: (_d, id) => {
      qc.invalidateQueries({ queryKey: ["purchase_returns"] });
      qc.invalidateQueries({ queryKey: ["purchases"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      logAudit({ entity: "return", entityId: id, action: "delete", summary: `حذف مرتجع شراء - ${supplier.name}` });
      toast.success("تم حذف المرتجع");
    },
  });

  const payMut = useMutation({
    mutationFn: ({ purchaseId, amount, note }: any) => recordSupplierPayment(purchaseId, amount, note),
    onSuccess: (data, vars) => {
      qc.invalidateQueries({ queryKey: ["purchases"] });
      qc.invalidateQueries({ queryKey: ["supplier_payment_logs"] });
      logAudit({
        entity: "payment", entityId: vars.purchaseId, action: "payment",
        summary: `سداد ${fmt(vars.amount, currency)} لفاتورة شراء #${data?.purchase_number} - ${supplier.name}`,
      });
      toast.success("تم تسجيل السداد");
      setPayModal(null); setPayAmount(""); setPayNote("");
    },
  });

  const delPurchaseMut = useMutation({
    mutationFn: (id: string) => deletePurchaseOffline(id),
    onSuccess: (_data, id) => {
      qc.invalidateQueries({ queryKey: ["purchases"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      logAudit({ entity: "purchase", entityId: id, action: "delete", summary: `حذف فاتورة شراء - ${supplier.name}` });
      toast.success("تم حذف فاتورة الشراء وتصحيح المخزون");
    },
  });

  const tabLists: Record<string, any[]> = { all: stats.list, unpaid: stats.unpaid, paid: stats.paid };

  return (
    <div className="p-4 max-w-5xl mx-auto space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <button onClick={onBack} className="flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors text-sm">
          <ChevronLeft className="h-4 w-4" /> رجوع
        </button>
        <div className="flex gap-2 flex-wrap">
          <Button size="sm" className="bg-blue-600 hover:bg-blue-700" onClick={() => setPurchaseOpen(true)}>
            <Receipt className="h-3.5 w-3.5 ml-1" /> فاتورة شراء جديدة
          </Button>
          <Button size="sm" variant="outline" onClick={() => onEdit(supplier)}><Pencil className="h-3.5 w-3.5 ml-1" /> تعديل</Button>
          <Button size="sm" variant="destructive" onClick={() => { if (confirm("حذف المورد؟")) onDelete(supplier.id); }}>
            <Trash2 className="h-3.5 w-3.5 ml-1" /> حذف
          </Button>
        </div>
      </div>

      <Card className="p-5">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div className="flex items-center gap-4">
            <div className={`rounded-full p-3 ${stats.remaining > 0 ? "bg-red-100 text-red-600" : "bg-green-100 text-green-600"}`}>
              <Truck className="h-7 w-7" />
            </div>
            <div>
              <h2 className="text-xl font-bold">{supplier.name}</h2>
              <div className="flex flex-wrap gap-3 mt-1 text-sm text-muted-foreground">
                {supplier.phone && <span className="flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{supplier.phone}</span>}
                {supplier.address && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{supplier.address}</span>}
              </div>
              {supplier.notes && <p className="text-sm text-muted-foreground mt-1 italic">{supplier.notes}</p>}
            </div>
          </div>
          {stats.remaining > 0
            ? <Badge variant="destructive">⚠️ علينا له {fmt(stats.remaining, currency)}</Badge>
            : stats.list.length > 0
            ? <Badge className="bg-green-600 text-white">✅ حسابه خلاص</Badge>
            : null}
        </div>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "إجمالي المشتريات", val: fmt(stats.totalPurchases, currency), icon: Receipt, color: "text-blue-500", bg: "bg-blue-50 dark:bg-blue-950" },
          { label: "إجمالي المدفوع له", val: fmt(stats.totalPaid, currency), icon: Wallet, color: "text-green-600", bg: "bg-green-50 dark:bg-green-950" },
          { label: "الباقي له علينا", val: fmt(stats.remaining, currency), icon: TrendingDown, color: stats.remaining > 0 ? "text-red-500" : "text-green-600", bg: stats.remaining > 0 ? "bg-red-50 dark:bg-red-950" : "bg-green-50 dark:bg-green-950" },
          { label: "عدد فواتير الشراء", val: stats.list.length, icon: Truck, color: "text-purple-500", bg: "bg-purple-50 dark:bg-purple-950" },
        ].map(s => (
          <Card key={s.label} className={`p-4 ${s.bg}`}>
            <s.icon className={`h-5 w-5 ${s.color} mb-2`} />
            <div className={`text-xl font-bold ${s.color}`}>{s.val}</div>
            <div className="text-xs text-muted-foreground mt-1">{s.label}</div>
          </Card>
        ))}
      </div>

      <SupplierPaymentLog supplier={supplier} logs={paymentLogs} currency={currency} />

      <div className="flex gap-2 flex-wrap">
        {[
          { key: "all", label: "كل الفواتير", count: stats.list.length },
          { key: "unpaid", label: "لسه علينا", count: stats.unpaid.length },
          { key: "paid", label: "متسددة", count: stats.paid.length },
        ].map(t => (
          <button key={t.key} onClick={() => setTab(t.key as any)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-all ${tab === t.key ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}>
            {t.label} ({t.count})
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {tabLists[tab].length === 0 && <Card className="p-8 text-center text-muted-foreground">لا توجد فواتير</Card>}
        {tabLists[tab].map((p: any) => {
          const remaining = Math.max(0, Number(p.total) - Number(p.paid));
          return (
            <Card key={p.id} className="p-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <div className="font-bold flex items-center gap-2">
                    فاتورة شراء #{p.purchase_number}
                    {remaining === 0 ? <Badge className="bg-green-100 text-green-700 text-xs">مسددة</Badge> : <Badge variant="destructive" className="text-xs">باقي {fmt(remaining, currency)}</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground">{new Date(p.created_at).toLocaleDateString("ar-EG-u-nu-latn")}</div>
                  {p.notes && <div className="text-xs text-muted-foreground italic mt-0.5">{p.notes}</div>}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="text-right text-sm">
                    <div>الإجمالي: <b>{fmt(p.total, currency)}</b></div>
                    <div className="text-green-600">مدفوع: {fmt(p.paid, currency)}</div>
                  </div>
                  {remaining > 0 && (
                    <Button size="sm" variant="outline" onClick={() => { setPayModal(p); setPayAmount(String(remaining)); }}>
                      سدد
                    </Button>
                  )}
                  <Button size="sm" variant="outline" className="text-amber-600 border-amber-300" onClick={() => setReturnModal(p)}>
                    <Undo2 className="h-3.5 w-3.5 ml-1" /> استرجاع
                  </Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive"
                    onClick={() => { if (confirm("حذف فاتورة الشراء؟ سيتم تصحيح المخزون")) delPurchaseMut.mutate(p.id); }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {myReturns.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-bold text-sm text-amber-600 flex items-center gap-1"><Undo2 className="h-4 w-4" /> مرتجعات الشراء ({myReturns.length})</h3>
          {myReturns.map((r: any) => (
            <Card key={r.id} className="p-3 flex items-center justify-between border-amber-200">
              <div>
                <div className="font-medium text-sm">مرتجع #{r.return_number} — فاتورة شراء #{r.purchase_number}</div>
                <div className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleDateString("ar-EG-u-nu-latn")}{r.reason ? ` • ${r.reason}` : ""}</div>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-amber-600">{fmt(r.total, currency)}</span>
                <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive"
                  onClick={() => { if (confirm("حذف المرتجع؟ سيتم إرجاع الكمية للمخزون وحساب المورد")) delReturnMut.mutate(r.id); }}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <PurchaseModal supplier={supplier} open={purchaseOpen} onClose={() => setPurchaseOpen(false)} currency={currency}
        onSuccess={() => { qc.invalidateQueries({ queryKey: ["purchases"] }); qc.invalidateQueries({ queryKey: ["products"] }); }} />

      <ReturnToSupplierModal purchase={returnModal} open={!!returnModal} onClose={() => setReturnModal(null)} currency={currency}
        onSuccess={() => { qc.invalidateQueries({ queryKey: ["purchases"] }); qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["purchase_returns"] }); }} />

      <Dialog open={!!payModal} onOpenChange={o => { if (!o) setPayModal(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>سداد فاتورة شراء #{payModal?.purchase_number}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>المبلغ</Label>
              <Input type="number" min="0" value={payAmount} onChange={e => setPayAmount(e.target.value)} autoFocus />
            </div>
            <div><Label>ملاحظة (اختياري)</Label><Input value={payNote} onChange={e => setPayNote(e.target.value)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayModal(null)}>إلغاء</Button>
            <Button onClick={() => {
              const amt = Number(payAmount);
              if (!amt || amt <= 0) { toast.error("أدخل مبلغ صحيح"); return; }
              payMut.mutate({ purchaseId: payModal.id, amount: amt, note: payNote || undefined });
            }} disabled={payMut.isPending}>تأكيد السداد</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─── MAIN PAGE ────────────────────────────────────────────────────────────────
function SuppliersPage() {
  const qc = useQueryClient();
  const { data: store } = useStoreSettings();
  const currency = store?.currency || "EGP";

  const { data: suppliers = [] } = useQuery({ queryKey: ["suppliers"], queryFn: getSuppliers, staleTime: 0 });
  const { data: purchases = [] } = useQuery({ queryKey: ["purchases"], queryFn: getPurchases, staleTime: 0 });
  const { data: paymentLogs = [] } = useQuery({ queryKey: ["supplier_payment_logs"], queryFn: getSupplierPaymentLogs, staleTime: 0 });

  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"all" | "debt" | "cleared">("all");
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [form, setForm] = useState<any>(emptyForm);
  const [selected, setSelected] = useState<any>(null);

  const f = (k: string, v: any) => setForm((p: any) => ({ ...p, [k]: v }));

  const saveMut = useMutation({
    mutationFn: ({ form, editId }: any) => saveSupplier(form, editId),
    onSuccess: (row, vars) => {
      qc.invalidateQueries({ queryKey: ["suppliers"] });
      logAudit({
        entity: "supplier", entityId: row.id, action: vars.editId ? "update" : "create",
        summary: `${vars.editId ? "تعديل" : "إضافة"} مورد: ${row.name}`, after: row,
      });
      toast.success(edit ? "تم تعديل المورد" : "تم إضافة المورد");
      setOpen(false); setEdit(null); setForm(emptyForm);
    },
  });

  const delMut = useMutation({
    mutationFn: (id: string) => deleteSupplier(id),
    onSuccess: (_data, id) => {
      const s = suppliers.find((x: any) => x.id === id);
      qc.invalidateQueries({ queryKey: ["suppliers"] });
      logAudit({ entity: "supplier", entityId: id, action: "delete", summary: `حذف مورد: ${s?.name || id}` });
      toast.success("تم حذف المورد"); setSelected(null);
    },
  });

  const enriched = useMemo(() => suppliers.map((s: any) => {
    const list = purchases.filter((p: any) => !p.deleted_at && (
      p.supplier_name?.trim().toLowerCase() === s.name?.trim().toLowerCase() ||
      (s.phone && p.supplier_phone && p.supplier_phone === s.phone)
    ));
    const total = list.reduce((sum: number, p: any) => sum + Number(p.total), 0);
    const paid = list.reduce((sum: number, p: any) => sum + Number(p.paid), 0);
    const remaining = Math.max(0, total - paid);
    return { ...s, count: list.length, total, remaining };
  }), [suppliers, purchases]);

  const totalDebt = enriched.reduce((s: number, c: any) => s + c.remaining, 0);
  const debtCount = enriched.filter((c: any) => c.remaining > 0).length;
  const clearedCount = enriched.filter((c: any) => c.remaining === 0 && c.count > 0).length;

  const filtered = useMemo(() => {
    let list = enriched;
    const q = search.toLowerCase();
    if (q) list = list.filter((c: any) => c.name?.toLowerCase().includes(q) || c.phone?.includes(q) || c.address?.toLowerCase().includes(q));
    if (tab === "debt") list = list.filter((c: any) => c.remaining > 0);
    if (tab === "cleared") list = list.filter((c: any) => c.remaining === 0 && c.count > 0);
    return list.sort((a: any, b: any) => b.remaining - a.remaining);
  }, [enriched, search, tab]);

  const tabDefs = [
    { key: "all", label: "الكل", count: enriched.length, icon: "🚚" },
    { key: "debt", label: "علينا مديونية", count: debtCount, icon: "⚠️" },
    { key: "cleared", label: "خلصنا حسابهم", count: clearedCount, icon: "✅" },
  ];

  if (selected) return (
    <SupplierDetail
      supplier={selected} purchases={purchases} paymentLogs={paymentLogs} currency={currency} qc={qc}
      onBack={() => setSelected(null)}
      onEdit={(s: any) => { setEdit(s); setForm(s); setOpen(true); setSelected(null); }}
      onDelete={(id: string) => delMut.mutate(id)}
    />
  );

  return (
    <div className="p-4 max-w-5xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Truck className="text-primary h-6 w-6" /> الموردون <Badge>{suppliers.length}</Badge>
        </h1>
        <Button onClick={() => { setEdit(null); setForm(emptyForm); setOpen(true); }}>
          <Plus className="h-4 w-4 ml-1" /> مورد جديد
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {[
          { label: "إجمالي المستحق للموردين", val: fmt(totalDebt, currency), icon: TrendingDown, color: "text-red-500", bg: "border-red-200" },
          { label: "موردون عندهم مستحقات", val: debtCount, icon: AlertCircle, color: "text-orange-500", bg: "border-orange-200" },
          { label: "خلصنا حسابهم", val: clearedCount, icon: CheckCircle2, color: "text-green-500", bg: "border-green-200" },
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
        {filtered.length === 0 && (
          <Card className="p-12 text-center text-muted-foreground">
            <Users className="h-8 w-8 mx-auto mb-2 opacity-40" />
            لا يوجد موردون في هذا القسم
          </Card>
        )}
        {filtered.map((s: any) => (
          <Card key={s.id} onClick={() => setSelected(s)}
            className={`p-4 cursor-pointer hover:shadow-md transition-all border-r-4 ${s.remaining > 0 ? "border-r-red-400" : s.count > 0 ? "border-r-green-400" : "border-r-muted"}`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`rounded-full p-2.5 shrink-0 ${s.remaining > 0 ? "bg-red-100 text-red-600" : "bg-green-100 text-green-600"}`}>
                  <Truck className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold truncate">{s.name}</div>
                  <div className="text-sm text-muted-foreground flex flex-wrap gap-3 mt-0.5">
                    {s.phone && <span className="flex items-center gap-1"><Phone className="h-3 w-3" />{s.phone}</span>}
                    {s.address && <span className="flex items-center gap-1 truncate"><MapPin className="h-3 w-3" />{s.address}</span>}
                    {s.count > 0 && <span className="text-xs">{s.count} فاتورة شراء</span>}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0 flex-wrap">
                {s.remaining > 0 && (
                  <div className="text-right">
                    <div className="text-xs text-muted-foreground">علينا له</div>
                    <div className="font-bold text-red-500 text-lg">{fmt(s.remaining, currency)}</div>
                  </div>
                )}
                {s.total > 0 && (
                  <div className="text-right hidden sm:block">
                    <div className="text-xs text-muted-foreground">إجمالي المشتريات</div>
                    <div className="font-semibold">{fmt(s.total, currency)}</div>
                  </div>
                )}
                {s.remaining === 0 && s.count > 0 && <Badge className="bg-green-100 text-green-700 text-xs">✅ خلاص</Badge>}
                <div className="flex gap-1" onClick={e => e.stopPropagation()}>
                  <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => { setEdit(s); setForm(s); setOpen(true); }}><Pencil className="h-3.5 w-3.5" /></Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => { if (confirm("حذف المورد؟")) delMut.mutate(s.id); }}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Dialog open={open} onOpenChange={o => { setOpen(o); if (!o) { setEdit(null); setForm(emptyForm); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>{edit ? "✏️ تعديل مورد" : "➕ إضافة مورد جديد"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>الاسم *</Label><Input value={form.name} onChange={e => f("name", e.target.value)} placeholder="اسم المورد / الشركة" autoFocus /></div>
            <div><Label>رقم الهاتف</Label><Input value={form.phone || ""} onChange={e => f("phone", e.target.value)} placeholder="01xxxxxxxxx" /></div>
            <div><Label>العنوان</Label><Input value={form.address || ""} onChange={e => f("address", e.target.value)} placeholder="عنوان المورد" /></div>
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
