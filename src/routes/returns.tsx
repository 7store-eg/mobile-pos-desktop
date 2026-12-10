import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Undo2, Plus, Search, Receipt, User, CheckSquare, Square, AlertCircle, Eye, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { fmt, dateFmt } from "@/lib/format";
import { logAudit } from "@/lib/auditLog";
import { useStoreSettings } from "@/hooks/useStore";
import {
  createReturnOffline, deleteReturnOffline, getCachedTable,
  getInvoiceItemsAll, getInvoices, getProducts, getReturnItemsAll, getReturns,
} from "@/lib/offlineDb";

export const Route = createFileRoute("/returns")({ component: ReturnsPage });

type ItemRow = {
  id: string;
  product_id: string | null;
  variant_id?: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  alreadyReturned: number;
  remaining: number;
};

function ReturnsPage() {
  const qc = useQueryClient();
  const { data: store } = useStoreSettings();
  const currency = store?.currency || "ج.م";

  const [open, setOpen] = useState(false);
  const [invNum, setInvNum] = useState("");
  const [reason, setReason] = useState("");
  const [invoice, setInvoice] = useState<any>(null);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [retQty, setRetQty] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [viewRet, setViewRet] = useState<any>(null);

  const { data: returns = [] } = useQuery({ queryKey: ["returns"], networkMode: "always", queryFn: getReturns });
  const { data: returnItems = [] } = useQuery({ queryKey: ["return_items"], networkMode: "always", queryFn: getReturnItemsAll });
  const { data: products = [] } = useQuery({ queryKey: ["products"], networkMode: "always", queryFn: getProducts });
  const { data: invoices = [] } = useQuery({ queryKey: ["invoices"], networkMode: "always", queryFn: getInvoices });
  const { data: invItems = [] } = useQuery({ queryKey: ["invoice_items_all"], networkMode: "always", queryFn: getInvoiceItemsAll });

  const reset = () => { setInvoice(null); setItems([]); setInvNum(""); setReason(""); setRetQty({}); };

  const lookup = async () => {
    const n = Number(invNum);
    if (!n) { toast.error("اكتب رقم الفاتورة"); return; }
    setLoading(true);
    try {
      const inv = invoices.find((i: any) => Number(i.invoice_number) === n);
      if (!inv) { toast.error("الفاتورة غير موجودة"); return; }
      const its = invItems.filter((it: any) => it.invoice_id === inv.id);
      const prevReturns = returns.filter((r: any) => r.invoice_id === inv.id);
      const retIds = prevReturns.map((r: any) => r.id);
      const returnedMap = new Map<string, number>();
      returnItems
        .filter((ri: any) => retIds.includes(ri.return_id))
        .forEach((ri: any) => {
          const key = (ri.product_id || ri.product_name) + ":" + (ri.variant_id || "");
          returnedMap.set(key, (returnedMap.get(key) || 0) + ri.quantity);
        });

      const rows: ItemRow[] = its.map((it: any) => ({
        id: it.id, product_id: it.product_id, variant_id: it.variant_id || null, product_name: it.product_name,
        quantity: it.quantity, unit_price: Number(it.unit_price),
        alreadyReturned: 0, remaining: it.quantity,
        _key: (it.product_id || it.product_name) + ":" + (it.variant_id || ""), _already: returnedMap.get((it.product_id || it.product_name) + ":" + (it.variant_id || "")) || 0,
      } as any));
      const consumed = new Map<string, number>();
      rows.forEach((r: any) => {
        const left = (r._already || 0) - (consumed.get(r._key) || 0);
        const take = Math.min(Math.max(0, left), r.quantity);
        r.alreadyReturned = take; r.remaining = r.quantity - take;
        consumed.set(r._key, (consumed.get(r._key) || 0) + take);
      });
      setInvoice(inv); setItems(rows); setRetQty({});
    } finally { setLoading(false); }
  };

  const setAll = (full: boolean) => {
    const next: Record<string, number> = {};
    items.forEach((it) => { next[it.id] = full ? it.remaining : 0; });
    setRetQty(next);
  };

  const total = useMemo(() => items.reduce((s, it) => s + (retQty[it.id] || 0) * it.unit_price, 0), [items, retQty]);
  const totalQty = useMemo(() => items.reduce((s, it) => s + (retQty[it.id] || 0), 0), [items, retQty]);

  const submit = async () => {
    const selected = items.map((it) => ({ ...it, retQ: retQty[it.id] || 0 })).filter((it) => it.retQ > 0);
    if (selected.length === 0) { toast.error("اختر منتجات للاسترجاع"); return; }
    for (const it of selected) {
      if (it.retQ > it.remaining) { toast.error(`كمية ${it.product_name} أكبر من المتاح`); return; }
    }
    setSubmitting(true);
    try {
      const cachedProducts = await getCachedTable<any>("products");
      const ret = await createReturnOffline(
        { invoice_id: invoice.id, reason: reason || null, total },
        selected.map((it) => ({ product_id: it.product_id, variant_id: it.variant_id || null, product_name: it.product_name, quantity: it.retQ, unit_price: it.unit_price, total: it.retQ * it.unit_price })),
        cachedProducts,
      );
      toast.success(`تم الاسترجاع #${ret.return_number}`);
      await logAudit({
        entity: "return", entityId: ret.id, action: "return",
        summary: `مرتجع #${ret.return_number} على فاتورة #${invoice.invoice_number} بقيمة ${fmt(total, currency)}`,
        after: ret,
      });
      qc.invalidateQueries({ queryKey: ["returns"] });
      qc.invalidateQueries({ queryKey: ["return_items"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      setOpen(false); reset();
    } finally { setSubmitting(false); }
  };

  const remove = async (id: string) => {
    if (!confirm("حذف هذا المرتجع؟ سيتم خصم الكمية من المخزون.")) return;
    const r = returns.find((x: any) => x.id === id);
    await deleteReturnOffline(id);
    await logAudit({ entity: "return", entityId: id, action: "delete", summary: `حذف مرتجع #${r?.return_number || id}`, before: r });
    toast.success("تم حذف المرتجع");
    qc.invalidateQueries({ queryKey: ["returns"] });
    qc.invalidateQueries({ queryKey: ["return_items"] });
    qc.invalidateQueries({ queryKey: ["products"] });
  };

  const stats = useMemo(() => {
    const today = new Date().toDateString();
    const todayList = returns.filter((r: any) => new Date(r.created_at).toDateString() === today);
    return {
      todayCount: todayList.length,
      todayTotal: todayList.reduce((s: number, r: any) => s + Number(r.total), 0),
      totalCount: returns.length,
      totalSum: returns.reduce((s: number, r: any) => s + Number(r.total), 0),
    };
  }, [returns]);

  const invoiceMap = useMemo(() => new Map(invoices.map((i: any) => [i.id, i])), [invoices]);
  const itemsByReturn = useMemo(() => {
    const m = new Map<string, any[]>();
    returnItems.forEach((ri: any) => {
      if (!m.has(ri.return_id)) m.set(ri.return_id, []);
      m.get(ri.return_id)!.push(ri);
    });
    return m;
  }, [returnItems]);

  return (
    <div className="p-4 space-y-4">
      <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
        <h1 className="text-2xl font-bold flex items-center gap-2"><Undo2 className="text-destructive" /> المرتجعات</h1>
        <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
          <DialogTrigger asChild>
            <Button size="lg" className="shadow-md"><Plus className="h-4 w-4 ml-1" /> استرجاع جديد</Button>
          </DialogTrigger>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2"><Undo2 className="h-5 w-5" /> استرجاع منتجات من فاتورة</DialogTitle>
            </DialogHeader>

            <div className="space-y-3">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Receipt className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input placeholder="رقم الفاتورة..." value={invNum} onChange={(e) => setInvNum(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && lookup()} className="pr-10 h-11 text-base" autoFocus />
                </div>
                <Button onClick={lookup} disabled={loading} className="h-11">
                  <Search className="h-4 w-4 ml-1" /> بحث
                </Button>
              </div>

              {invoice && (
                <>
                  <Card className="p-3 bg-secondary/40">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                      <div><div className="text-xs text-muted-foreground">رقم الفاتورة</div><div className="font-bold">#{invoice.invoice_number}</div></div>
                      <div><div className="text-xs text-muted-foreground flex items-center gap-1"><User className="h-3 w-3" /> العميل</div><div className="font-medium truncate">{invoice.customer_name || "—"}</div></div>
                      <div><div className="text-xs text-muted-foreground">التاريخ</div><div className="font-medium">{dateFmt(invoice.created_at)}</div></div>
                      <div><div className="text-xs text-muted-foreground">إجمالي الفاتورة</div><div className="font-bold text-primary">{fmt(invoice.total, currency)}</div></div>
                    </div>
                  </Card>

                  <div className="flex items-center justify-between">
                    <div className="text-sm font-medium">عناصر الفاتورة</div>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => setAll(true)}><CheckSquare className="h-3.5 w-3.5 ml-1" /> تحديد الكل</Button>
                      <Button size="sm" variant="ghost" onClick={() => setAll(false)}><Square className="h-3.5 w-3.5 ml-1" /> مسح</Button>
                    </div>
                  </div>

                  <div className="border rounded-lg max-h-80 overflow-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-muted text-right sticky top-0">
                        <tr>
                          <th className="p-2">المنتج</th><th className="p-2 text-center">المباع</th>
                          <th className="p-2 text-center">المسترجع سابقًا</th><th className="p-2 text-center">المتاح</th>
                          <th className="p-2 text-center">السعر</th><th className="p-2 text-center">كمية الاسترجاع</th>
                          <th className="p-2 text-left">الإجمالي</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((it) => {
                          const q = retQty[it.id] || 0;
                          const lineTotal = q * it.unit_price;
                          return (
                            <tr key={it.id} className={`border-t ${it.remaining === 0 ? "opacity-50 bg-muted/30" : ""}`}>
                              <td className="p-2 font-medium">{it.product_name}</td>
                              <td className="p-2 text-center">{it.quantity}</td>
                              <td className="p-2 text-center">
                                {it.alreadyReturned > 0
                                  ? <Badge variant="outline" className="text-orange-600 border-orange-300">{it.alreadyReturned}</Badge>
                                  : <span className="text-muted-foreground">0</span>}
                              </td>
                              <td className="p-2 text-center"><Badge variant={it.remaining > 0 ? "secondary" : "outline"}>{it.remaining}</Badge></td>
                              <td className="p-2 text-center text-muted-foreground">{fmt(it.unit_price, currency)}</td>
                              <td className="p-2 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  <Button size="icon" variant="ghost" className="h-7 w-7" disabled={it.remaining === 0}
                                    onClick={() => setRetQty({ ...retQty, [it.id]: Math.max(0, q - 1) })}>−</Button>
                                  <Input type="number" min={0} max={it.remaining} value={q} disabled={it.remaining === 0}
                                    onChange={(e) => setRetQty({ ...retQty, [it.id]: Math.max(0, Math.min(it.remaining, Number(e.target.value) || 0)) })}
                                    className="h-8 w-16 text-center" />
                                  <Button size="icon" variant="ghost" className="h-7 w-7" disabled={it.remaining === 0 || q >= it.remaining}
                                    onClick={() => setRetQty({ ...retQty, [it.id]: Math.min(it.remaining, q + 1) })}>+</Button>
                                </div>
                              </td>
                              <td className="p-2 text-left font-bold">{q > 0 ? fmt(lineTotal, currency) : "—"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {items.every((i) => i.remaining === 0) && (
                    <div className="flex items-center gap-2 p-3 rounded-lg bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300 text-sm">
                      <AlertCircle className="h-4 w-4" /> كل عناصر هذه الفاتورة تم استرجاعها بالفعل.
                    </div>
                  )}

                  <div>
                    <Label>سبب الاسترجاع (اختياري)</Label>
                    <Input value={reason} placeholder="مثال: عيب في المنتج، رغبة العميل..." onChange={(e) => setReason(e.target.value)} />
                  </div>

                  <Card className="p-3 bg-destructive/5 border-destructive/30">
                    <div className="flex justify-between text-sm mb-1">
                      <span className="text-muted-foreground">عدد القطع المرتجعة</span><span className="font-bold">{totalQty}</span>
                    </div>
                    <div className="flex justify-between text-lg font-bold">
                      <span>إجمالي الاسترجاع</span><span className="text-destructive">{fmt(total, currency)}</span>
                    </div>
                  </Card>
                </>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>إلغاء</Button>
              <Button onClick={submit} disabled={!invoice || submitting || totalQty === 0} variant="destructive">
                {submitting ? "جاري الحفظ..." : "تأكيد الاسترجاع"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="p-3"><div className="text-xs text-muted-foreground">مرتجعات اليوم</div><div className="text-2xl font-bold">{stats.todayCount}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">قيمة اليوم</div><div className="text-2xl font-bold text-destructive">{fmt(stats.todayTotal, currency)}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">إجمالي المرتجعات</div><div className="text-2xl font-bold">{stats.totalCount}</div></Card>
        <Card className="p-3"><div className="text-xs text-muted-foreground">القيمة الكلية</div><div className="text-2xl font-bold text-destructive">{fmt(stats.totalSum, currency)}</div></Card>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50">
            <tr className="text-right">
              <th className="p-3">رقم</th><th className="p-3">فاتورة</th><th className="p-3">العميل</th>
              <th className="p-3">عدد العناصر</th><th className="p-3">السبب</th><th className="p-3">الإجمالي</th>
              <th className="p-3">التاريخ</th><th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {returns.map((r: any) => {
              const inv: any = invoiceMap.get(r.invoice_id);
              const ris = itemsByReturn.get(r.id) || [];
              return (
                <tr key={r.id} className="border-t hover:bg-muted/30">
                  <td className="p-3 font-bold">#{r.return_number}</td>
                  <td className="p-3">{inv ? `#${inv.invoice_number}` : "-"}</td>
                  <td className="p-3">{inv?.customer_name || "—"}</td>
                  <td className="p-3"><Badge variant="secondary">{ris.length}</Badge></td>
                  <td className="p-3 max-w-[200px] truncate">{r.reason || "—"}</td>
                  <td className="p-3 text-destructive font-bold">{fmt(r.total, currency)}</td>
                  <td className="p-3 text-muted-foreground text-xs">{dateFmt(r.created_at)}</td>
                  <td className="p-3 flex gap-1">
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setViewRet({ ...r, _items: ris, _inv: inv })}>
                      <Eye className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => remove(r.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              );
            })}
            {returns.length === 0 && (
              <tr><td colSpan={8} className="p-12 text-center text-muted-foreground">
                <Undo2 className="h-10 w-10 mx-auto mb-2 opacity-30" />
                لا توجد مرتجعات بعد
              </td></tr>
            )}
          </tbody>
        </table>
      </Card>

      <Dialog open={!!viewRet} onOpenChange={(o) => !o && setViewRet(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>تفاصيل المرتجع #{viewRet?.return_number}</DialogTitle></DialogHeader>
          {viewRet && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div><span className="text-muted-foreground">الفاتورة: </span>#{viewRet._inv?.invoice_number}</div>
                <div><span className="text-muted-foreground">العميل: </span>{viewRet._inv?.customer_name || "—"}</div>
                <div className="col-span-2"><span className="text-muted-foreground">السبب: </span>{viewRet.reason || "—"}</div>
                <div className="col-span-2"><span className="text-muted-foreground">التاريخ: </span>{dateFmt(viewRet.created_at)}</div>
              </div>
              <div className="border rounded-lg overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-right"><tr><th className="p-2">المنتج</th><th className="p-2">الكمية</th><th className="p-2">السعر</th><th className="p-2">الإجمالي</th></tr></thead>
                  <tbody>
                    {viewRet._items?.map((ri: any) => (
                      <tr key={ri.id} className="border-t">
                        <td className="p-2">{ri.product_name}</td>
                        <td className="p-2">{ri.quantity}</td>
                        <td className="p-2">{fmt(ri.unit_price, currency)}</td>
                        <td className="p-2 font-bold">{fmt(ri.total, currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-between font-bold text-lg pt-2 border-t">
                <span>الإجمالي</span><span className="text-destructive">{fmt(viewRet.total, currency)}</span>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
