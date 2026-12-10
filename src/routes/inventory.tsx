import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { fmt } from "@/lib/format";
import { useStoreSettings } from "@/hooks/useStore";
import { getCachedTable, cacheTable, localId, getProducts, getInvoiceItemsAll, getInvoices } from "@/lib/offlineDb";
import { Plus, Warehouse, TrendingUp, TrendingDown, Package, ShoppingBag, DollarSign, BarChart3 } from "lucide-react";

export const Route = createFileRoute("/inventory")({ component: InventoryPage });

async function getPurchases() { return getCachedTable<any>("purchases"); }
async function savePurchase(form: any) {
  const rows = await getCachedTable<any>("purchases");
  const id = localId("pur");
  const row = { ...form, id, created_at: new Date().toISOString() };
  await cacheTable("purchases", [row, ...rows]);
  // Update product stock
  const products = await getCachedTable<any>("products");
  const updated = products.map((p: any) =>
    p.id === form.product_id ? { ...p, stock: Number(p.stock) + Number(form.quantity), cost_price: Number(form.cost_price), updated_at: new Date().toISOString() } : p
  );
  await cacheTable("products", updated);
  return row;
}
async function deletePurchase(id: string) {
  const rows = await getCachedTable<any>("purchases");
  const row = rows.find((r: any) => r.id === id);
  if (row) {
    const products = await getCachedTable<any>("products");
    const updated = products.map((p: any) =>
      p.id === row.product_id ? { ...p, stock: Math.max(0, Number(p.stock) - Number(row.quantity)) } : p
    );
    await cacheTable("products", updated);
  }
  await cacheTable("purchases", rows.filter((r: any) => r.id !== id));
}

const emptyForm = { product_id: "", product_name: "", quantity: 1, cost_price: 0, sell_price: 0, supplier: "", notes: "" };

function InventoryPage() {
  const qc = useQueryClient();
  const { data: store } = useStoreSettings();
  const currency = store?.currency || "ج.م";
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<any>(emptyForm);
  const [tab, setTab] = useState("overview");

  const { data: purchases = [] } = useQuery({ queryKey: ["purchases"], queryFn: getPurchases, staleTime: 0 });
  const { data: products = [] } = useQuery({ queryKey: ["products"], queryFn: getProducts, staleTime: 0 });
  const { data: invoiceItems = [] } = useQuery({ queryKey: ["invoice_items"], queryFn: getInvoiceItemsAll, staleTime: 0 });
  const { data: invoices = [] } = useQuery({ queryKey: ["invoices"], queryFn: getInvoices, staleTime: 0 });

  const saveMut = useMutation({
    mutationFn: () => savePurchase({ ...form, quantity: Number(form.quantity), cost_price: Number(form.cost_price), sell_price: Number(form.sell_price) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["purchases"] }); qc.invalidateQueries({ queryKey: ["products"] }); toast.success("تم تسجيل الشراء ✓"); setOpen(false); setForm(emptyForm); },
    onError: () => toast.error("حدث خطأ"),
  });

  const delMut = useMutation({
    mutationFn: deletePurchase,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["purchases"] }); qc.invalidateQueries({ queryKey: ["products"] }); toast.success("تم الحذف"); },
  });

  const f = (k: string, v: any) => setForm((p: any) => ({ ...p, [k]: v }));

  // Stats
  const totalPurchaseCost = purchases.reduce((s: number, p: any) => s + Number(p.cost_price) * Number(p.quantity), 0);
  const totalSalesRevenue = invoices.filter((i: any) => !i.deleted_at).reduce((s: number, i: any) => s + Number(i.total), 0);
  const totalSalesCost = invoiceItems.reduce((s: number, it: any) => {
    const p = products.find((x: any) => x.id === it.product_id);
    return s + (p ? Number(p.cost_price) * Number(it.quantity) : 0);
  }, 0);
  const totalProfit = totalSalesRevenue - totalSalesCost;
  const stockValue = products.reduce((s: number, p: any) => s + Number(p.cost_price) * Number(p.stock), 0);
  const stockSellValue = products.reduce((s: number, p: any) => s + Number(p.sell_price) * Number(p.stock), 0);
  const lowStock = products.filter((p: any) => !p.deleted_at && p.stock <= p.min_stock);

  // Per-product stats
  const productStats = products.filter((p: any) => !p.deleted_at).map((p: any) => {
    const sold = invoiceItems.filter((it: any) => it.product_id === p.id).reduce((s: number, it: any) => s + Number(it.quantity), 0);
    const bought = purchases.filter((pu: any) => pu.product_id === p.id).reduce((s: number, pu: any) => s + Number(pu.quantity), 0);
    const revenue = invoiceItems.filter((it: any) => it.product_id === p.id).reduce((s: number, it: any) => s + Number(it.total), 0);
    const cost = sold * Number(p.cost_price);
    return { ...p, sold, bought, revenue, cost, profit: revenue - cost };
  }).sort((a: any, b: any) => b.profit - a.profit);

  return (
    <div className="p-4 max-w-6xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold flex items-center gap-2"><Warehouse className="text-primary" /> المخزن</h1>
        <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4 ml-1" /> تسجيل شراء جديد</Button>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "إجمالي المشتريات", val: fmt(totalPurchaseCost, currency), icon: ShoppingBag, color: "text-blue-500", bg: "bg-blue-500/10" },
          { label: "إجمالي المبيعات", val: fmt(totalSalesRevenue, currency), icon: TrendingUp, color: "text-green-500", bg: "bg-green-500/10" },
          { label: "صافي الربح", val: fmt(totalProfit, currency), icon: DollarSign, color: totalProfit >= 0 ? "text-green-600" : "text-red-500", bg: totalProfit >= 0 ? "bg-green-500/10" : "bg-red-500/10" },
          { label: "قيمة المخزون (شراء)", val: fmt(stockValue, currency), icon: Package, color: "text-purple-500", bg: "bg-purple-500/10" },
        ].map(s => (
          <Card key={s.label} className="p-4">
            <div className={`inline-flex p-2 rounded-lg ${s.bg} mb-2`}><s.icon className={`h-5 w-5 ${s.color}`} /></div>
            <div className={`text-xl font-bold ${s.color}`}>{s.val}</div>
            <div className="text-xs text-muted-foreground mt-1">{s.label}</div>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Card className="p-4 text-center">
          <div className="text-2xl font-bold text-orange-500">{fmt(stockValue, currency)}</div>
          <div className="text-sm text-muted-foreground">قيمة المخزون (بسعر الشراء)</div>
        </Card>
        <Card className="p-4 text-center">
          <div className="text-2xl font-bold text-teal-500">{fmt(stockSellValue, currency)}</div>
          <div className="text-sm text-muted-foreground">قيمة المخزون (بسعر البيع)</div>
        </Card>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="w-full">
          <TabsTrigger value="overview" className="flex-1">تحليل المنتجات</TabsTrigger>
          <TabsTrigger value="purchases" className="flex-1">سجل المشتريات</TabsTrigger>
          <TabsTrigger value="lowstock" className="flex-1">منخفض المخزون <Badge variant="destructive" className="mr-1">{lowStock.length}</Badge></TabsTrigger>
        </TabsList>

        {/* Product Analysis */}
        <TabsContent value="overview">
          <Card className="overflow-hidden">
            <div className="p-3 border-b font-semibold flex items-center gap-2"><BarChart3 className="h-4 w-4" /> تحليل كل منتج</div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50">
                  <tr className="text-right">
                    <th className="p-3">المنتج</th><th className="p-3">الفئة</th>
                    <th className="p-3">جبنا</th><th className="p-3">بعنا</th><th className="p-3">فاضل</th>
                    <th className="p-3">الإيراد</th><th className="p-3">التكلفة</th><th className="p-3">الربح</th>
                  </tr>
                </thead>
                <tbody>
                  {productStats.map((p: any) => (
                    <tr key={p.id} className="border-t hover:bg-muted/30">
                      <td className="p-3 font-medium">{p.name}</td>
                      <td className="p-3"><Badge variant="outline">{p.category || "—"}</Badge></td>
                      <td className="p-3 text-center">{p.bought}</td>
                      <td className="p-3 text-center">{p.sold}</td>
                      <td className="p-3 text-center"><Badge variant={p.stock > p.min_stock ? "secondary" : "destructive"}>{p.stock}</Badge></td>
                      <td className="p-3 text-green-600">{fmt(p.revenue, currency)}</td>
                      <td className="p-3 text-muted-foreground">{fmt(p.cost, currency)}</td>
                      <td className="p-3 font-bold"><span className={p.profit >= 0 ? "text-green-600" : "text-red-500"}>{fmt(p.profit, currency)}</span></td>
                    </tr>
                  ))}
                  {productStats.length === 0 && <tr><td colSpan={8} className="p-12 text-center text-muted-foreground">لا توجد منتجات</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        {/* Purchases */}
        <TabsContent value="purchases">
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50">
                  <tr className="text-right">
                    <th className="p-3">التاريخ</th><th className="p-3">المنتج</th>
                    <th className="p-3">الكمية</th><th className="p-3">سعر الشراء</th>
                    <th className="p-3">سعر البيع</th><th className="p-3">الإجمالي</th>
                    <th className="p-3">المورد</th><th className="p-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {purchases.map((p: any) => (
                    <tr key={p.id} className="border-t hover:bg-muted/30">
                      <td className="p-3 text-muted-foreground">{new Date(p.created_at).toLocaleDateString("ar-EG-u-nu-latn", { year: "numeric", month: "short", day: "numeric" })}</td>
                      <td className="p-3 font-medium">{p.product_name}</td>
                      <td className="p-3 text-center">{p.quantity}</td>
                      <td className="p-3">{fmt(p.cost_price, currency)}</td>
                      <td className="p-3 text-primary">{fmt(p.sell_price, currency)}</td>
                      <td className="p-3 font-bold">{fmt(Number(p.cost_price) * Number(p.quantity), currency)}</td>
                      <td className="p-3 text-muted-foreground">{p.supplier || "—"}</td>
                      <td className="p-3">
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => { if (confirm("حذف؟")) delMut.mutate(p.id); }}>✕</Button>
                      </td>
                    </tr>
                  ))}
                  {purchases.length === 0 && <tr><td colSpan={8} className="p-12 text-center text-muted-foreground">لا توجد مشتريات مسجلة</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        {/* Low Stock */}
        <TabsContent value="lowstock">
          <Card className="overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr className="text-right">
                  <th className="p-3">المنتج</th><th className="p-3">الفئة</th><th className="p-3">المخزون</th><th className="p-3">الحد الأدنى</th><th className="p-3">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {lowStock.map((p: any) => (
                  <tr key={p.id} className="border-t">
                    <td className="p-3 font-medium">{p.name}</td>
                    <td className="p-3"><Badge variant="outline">{p.category || "—"}</Badge></td>
                    <td className="p-3 text-center font-bold">{p.stock}</td>
                    <td className="p-3 text-center text-muted-foreground">{p.min_stock}</td>
                    <td className="p-3"><Badge variant={p.stock === 0 ? "destructive" : "outline"} className="text-orange-500">{p.stock === 0 ? "نفذ" : "منخفض"}</Badge></td>
                  </tr>
                ))}
                {lowStock.length === 0 && <tr><td colSpan={5} className="p-12 text-center text-green-600 font-medium">✅ المخزون ممتاز</td></tr>}
              </tbody>
            </table>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Add Purchase Dialog */}
      <Dialog open={open} onOpenChange={o => { setOpen(o); if (!o) setForm(emptyForm); }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>🛒 تسجيل شراء جديد</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>اختر منتج موجود (اختياري)</Label>
              <Select value={form.product_id} onValueChange={v => {
                const p = products.find((x: any) => x.id === v);
                if (p) f("product_id", v); f("product_name", p?.name || form.product_name); f("cost_price", p?.cost_price || form.cost_price); f("sell_price", p?.sell_price || form.sell_price);
              }}>
                <SelectTrigger><SelectValue placeholder="اختر منتج..." /></SelectTrigger>
                <SelectContent>
                  {products.filter((p: any) => !p.deleted_at).map((p: any) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div><Label>اسم المنتج *</Label><Input value={form.product_name} onChange={e => f("product_name", e.target.value)} placeholder="اكتب اسم المنتج" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>الكمية المشتراة</Label><Input type="number" min={1} value={form.quantity} onChange={e => f("quantity", e.target.value)} /></div>
              <div><Label>سعر الشراء (للقطعة)</Label><Input type="number" value={form.cost_price} onChange={e => f("cost_price", e.target.value)} /></div>
              <div><Label>سعر البيع (للقطعة)</Label><Input type="number" value={form.sell_price} onChange={e => f("sell_price", e.target.value)} /></div>
              <div><Label>اسم المورد</Label><Input value={form.supplier} onChange={e => f("supplier", e.target.value)} placeholder="اختياري" /></div>
            </div>
            {form.cost_price > 0 && form.quantity > 0 && (
              <div className="bg-muted/50 rounded-lg p-3 space-y-1 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">إجمالي التكلفة:</span><span className="font-bold text-blue-600">{fmt(Number(form.cost_price) * Number(form.quantity), currency)}</span></div>
                {form.sell_price > 0 && <div className="flex justify-between"><span className="text-muted-foreground">الربح المتوقع:</span><span className="font-bold text-green-600">{fmt((Number(form.sell_price) - Number(form.cost_price)) * Number(form.quantity), currency)}</span></div>}
              </div>
            )}
            <div><Label>ملاحظات</Label><Textarea value={form.notes} onChange={e => f("notes", e.target.value)} rows={2} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>إلغاء</Button>
            <Button onClick={() => { if (!form.product_name) { toast.error("اكتب اسم المنتج"); return; } saveMut.mutate(); }} disabled={saveMut.isPending}>تسجيل الشراء</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
