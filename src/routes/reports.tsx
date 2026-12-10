import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BarChart3, TrendingUp, Package, AlertTriangle, DollarSign, Wallet, Users, CreditCard, Download } from "lucide-react";
import { fmt } from "@/lib/format";
import { useStoreSettings } from "@/hooks/useStore";
import { getInvoices, getProducts, getInvoiceItemsAll, getCachedTable, getSuppliers, getPurchases } from "@/lib/offlineDb";
import { downloadCsv } from "@/lib/csvExport";
import { logAudit } from "@/lib/auditLog";

export const Route = createFileRoute("/reports")({ component: Reports });

type Period = "today" | "week" | "month" | "year" | "all";

function Reports() {
  const { data: store } = useStoreSettings();
  const currency = store?.currency || "ج.م";
  const [period, setPeriod] = useState<Period>("month");

  const { data: products = [] } = useQuery({ queryKey: ["products"], networkMode: "always", queryFn: getProducts });
  const { data: invoices = [] } = useQuery({ queryKey: ["invoices"], networkMode: "always", queryFn: getInvoices });
  const { data: invoiceItems = [] } = useQuery({ queryKey: ["invoice_items"], networkMode: "always", queryFn: getInvoiceItemsAll });
  const { data: customers = [] } = useQuery({ queryKey: ["customers_tbl"], networkMode: "always", queryFn: () => getCachedTable("customers") });
  const { data: suppliers = [] } = useQuery({ queryKey: ["suppliers"], networkMode: "always", queryFn: getSuppliers });
  const { data: purchases = [] } = useQuery({ queryKey: ["purchases"], networkMode: "always", queryFn: getPurchases });

  const now = new Date();

  const periodInvs = useMemo(() => (invoices as any[]).filter((i: any) => {
    const d = new Date(i.created_at);
    if (period === "today") return d.toDateString() === now.toDateString();
    if (period === "week") return (now.getTime() - d.getTime()) <= 7 * 86400000;
    if (period === "month") return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    if (period === "year") return d.getFullYear() === now.getFullYear();
    return true;
  }), [invoices, period]);

  const totalRevenue = periodInvs.reduce((s: number, i: any) => s + Number(i.total), 0);
  const totalPaid = periodInvs.reduce((s: number, i: any) => s + Number(i.paid), 0);
  const totalRemaining = periodInvs.reduce((s: number, i: any) => s + Math.max(0, Number(i.total) - Number(i.paid)), 0);
  const totalSalesCost = (invoiceItems as any[])
    .filter((it: any) => periodInvs.some((i: any) => i.id === it.invoice_id))
    .reduce((s: number, it: any) => {
      const p = (products as any[]).find((x: any) => x.id === it.product_id);
      return s + (p ? Number(p.cost_price) * Number(it.quantity) : 0);
    }, 0);
  const grossProfit = totalRevenue - totalSalesCost;

  const byPayMethod = useMemo(() => {
    const map: Record<string, number> = {};
    periodInvs.forEach((i: any) => { map[i.payment_method] = (map[i.payment_method] || 0) + Number(i.total); });
    return map;
  }, [periodInvs]);

  const topCustomers = useMemo(() => {
    const map: Record<string, number> = {};
    periodInvs.forEach((i: any) => { if (i.customer_name) map[i.customer_name] = (map[i.customer_name] || 0) + Number(i.total); });
    return Object.entries(map).sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [periodInvs]);

  // Customer debts (all time)
  const custDebts = useMemo(() => {
    return (customers as any[]).map((c: any) => {
      const ci = (invoices as any[]).filter((i: any) => i.customer_name?.toLowerCase() === c.name?.toLowerCase());
      const rem = ci.reduce((s: number, i: any) => s + Math.max(0, Number(i.total) - Number(i.paid)), 0);
      return { name: c.name, remaining: rem };
    }).filter(c => c.remaining > 0).sort((a, b) => b.remaining - a.remaining).slice(0, 10);
  }, [customers, invoices]);

  // مبيعات الهدوم حسب المقاس واللون (من الفواتير في الفترة المختارة)
  const variantSales = useMemo(() => {
    const invIds = new Set(periodInvs.map((i: any) => i.id));
    const bySize: Record<string, { qty: number; total: number }> = {};
    const byColor: Record<string, { qty: number; total: number }> = {};
    const byPiece: Record<string, { qty: number; total: number }> = {};
    (invoiceItems as any[]).forEach((it: any) => {
      if (!invIds.has(it.invoice_id) || !it.variant_id) return;
      const p = (products as any[]).find((x: any) => x.id === it.product_id);
      const v = (p?.variants || []).find((x: any) => x.id === it.variant_id);
      const size = v?.size || "", color = v?.color || "";
      const q = Number(it.quantity), t = Number(it.total);
      if (size) { bySize[size] = bySize[size] || { qty: 0, total: 0 }; bySize[size].qty += q; bySize[size].total += t; }
      if (color) { byColor[color] = byColor[color] || { qty: 0, total: 0 }; byColor[color].qty += q; byColor[color].total += t; }
      const key = `${it.product_name}${it.unit_label ? " — " + it.unit_label : ""}`;
      byPiece[key] = byPiece[key] || { qty: 0, total: 0 }; byPiece[key].qty += q; byPiece[key].total += t;
    });
    const sort = (o: Record<string, { qty: number; total: number }>) => Object.entries(o).sort((a, b) => b[1].qty - a[1].qty);
    return { sizes: sort(bySize), colors: sort(byColor), pieces: sort(byPiece).slice(0, 8) };
  }, [periodInvs, invoiceItems, products]);

  const totalDebt = (invoices as any[]).reduce((s: number, i: any) => s + Math.max(0, Number(i.total) - Number(i.paid)), 0);

  const stockValue = (products as any[]).reduce((s: number, p: any) => s + Number(p.cost_price) * Number(p.stock), 0);
  const lowStock = (products as any[]).filter((p: any) => !p.deleted_at && p.stock <= (p.min_stock || 0));

  const methodLabels: Record<string, string> = {
    cash: "💵 نقدي", card: "💳 بطاقة", transfer: "📲 تحويل",
    installment: "🗓 تقسيط", debt: "⚠️ مديونية",
  };

  const periods: { k: Period; l: string }[] = [
    { k: "today", l: "اليوم" }, { k: "week", l: "أسبوع" },
    { k: "month", l: "الشهر" }, { k: "year", l: "السنة" }, { k: "all", l: "الكل" },
  ];

  const exportProducts = () => {
    downloadCsv("المنتجات.csv", (products as any[]).map((p: any) => ({
      الاسم: p.name, الكود: p.sku || "", الفئة: p.category || "", الوحدة: p.unit || "",
      "سعر الشراء": p.cost_price, "سعر البيع": p.sell_price, الكمية: p.stock, "حد التنبيه": p.min_stock, الباركود: p.barcode || "",
    })));
    logAudit({ entity: "product", action: "create", summary: `تصدير قائمة المنتجات (${products.length}) إلى Excel/CSV` });
  };
  const exportInvoices = () => {
    downloadCsv("الفواتير.csv", (invoices as any[]).map((i: any) => ({
      "رقم الفاتورة": i.invoice_number, العميل: i.customer_name || "", الهاتف: i.customer_phone || "",
      الإجمالي: i.total, المدفوع: i.paid, المتبقي: Math.max(0, Number(i.total) - Number(i.paid)),
      "طريقة الدفع": i.payment_method, التاريخ: i.created_at,
    })));
    logAudit({ entity: "invoice", action: "create", summary: `تصدير قائمة الفواتير (${invoices.length}) إلى Excel/CSV` });
  };
  const exportCustomers = () => {
    downloadCsv("العملاء.csv", (customers as any[]).map((c: any) => ({
      الاسم: c.name, الهاتف: c.phone || "", العنوان: c.address || "", ملاحظات: c.notes || "",
    })));
    logAudit({ entity: "customer", action: "create", summary: `تصدير قائمة العملاء (${customers.length}) إلى Excel/CSV` });
  };
  const exportSuppliers = () => {
    downloadCsv("الموردون.csv", (suppliers as any[]).map((s: any) => ({
      الاسم: s.name, الهاتف: s.phone || "", العنوان: s.address || "", ملاحظات: s.notes || "",
    })));
    logAudit({ entity: "supplier", action: "create", summary: `تصدير قائمة الموردين (${suppliers.length}) إلى Excel/CSV` });
  };
  const exportPurchases = () => {
    downloadCsv("فواتير_الشراء.csv", (purchases as any[]).map((p: any) => ({
      "رقم الفاتورة": p.purchase_number, المورد: p.supplier_name, الإجمالي: p.total, المدفوع: p.paid,
      المتبقي: Math.max(0, Number(p.total) - Number(p.paid)), التاريخ: p.created_at,
    })));
    logAudit({ entity: "purchase", action: "create", summary: `تصدير فواتير الشراء (${purchases.length}) إلى Excel/CSV` });
  };

  return (
    <div className="p-4 space-y-4 max-w-6xl mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-bold flex items-center gap-2"><BarChart3 /> التقارير</h1>
        <div className="flex gap-2 flex-wrap">
          {periods.map(p => (
            <Button key={p.k} size="sm" variant={period === p.k ? "default" : "outline"} onClick={() => setPeriod(p.k)}>{p.l}</Button>
          ))}
        </div>
      </div>

      <Card className="p-4">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
          <span className="font-semibold text-sm flex items-center gap-1"><Download className="h-4 w-4" /> تصدير إلى Excel / CSV</span>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button size="sm" variant="outline" onClick={exportProducts}>المنتجات</Button>
          <Button size="sm" variant="outline" onClick={exportInvoices}>الفواتير</Button>
          <Button size="sm" variant="outline" onClick={exportCustomers}>العملاء</Button>
          <Button size="sm" variant="outline" onClick={exportSuppliers}>الموردون</Button>
          <Button size="sm" variant="outline" onClick={exportPurchases}>فواتير الشراء</Button>
        </div>
      </Card>

      {/* Main KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "إجمالي المبيعات", val: fmt(totalRevenue, currency), icon: TrendingUp, color: "text-primary bg-primary/10" },
          { label: "المحصّل فعلياً", val: fmt(totalPaid, currency), icon: Wallet, color: "text-green-600 bg-green-500/10" },
          { label: "الديون المتبقية", val: fmt(totalRemaining, currency), icon: AlertTriangle, color: "text-destructive bg-destructive/10" },
          { label: "صافي الربح (تقريبي)", val: fmt(grossProfit, currency), icon: DollarSign, color: `${grossProfit >= 0 ? "text-green-600 bg-green-500/10" : "text-destructive bg-destructive/10"}` },
          { label: "عدد الفواتير", val: periodInvs.length, icon: BarChart3, color: "text-accent bg-accent/10" },
          { label: "إجمالي ديون الكل", val: fmt(totalDebt, currency), icon: CreditCard, color: "text-orange-500 bg-orange-500/10" },
          { label: "قيمة المخزون", val: fmt(stockValue, currency), icon: Package, color: "text-purple-500 bg-purple-500/10" },
          { label: "منتجات منخفضة", val: lowStock.length, icon: AlertTriangle, color: "text-amber-500 bg-amber-500/10" },
        ].map(s => (
          <Card key={s.label} className="p-4 flex items-center gap-3">
            <div className={`p-2.5 rounded-xl ${s.color.split(" ")[1]}`}>
              <s.icon className={`h-5 w-5 ${s.color.split(" ")[0]}`} />
            </div>
            <div>
              <div className="text-xs text-muted-foreground">{s.label}</div>
              <div className={`text-lg font-bold ${s.color.split(" ")[0]}`}>{s.val}</div>
            </div>
          </Card>
        ))}
      </div>

      {/* مبيعات الهدوم حسب المقاس واللون */}
      {(variantSales.sizes.length > 0 || variantSales.colors.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { title: "👕 الأكثر مبيعًا حسب المقاس", rows: variantSales.sizes },
            { title: "🎨 الأكثر مبيعًا حسب اللون", rows: variantSales.colors },
            { title: "🏷️ أكتر القطع مبيعًا", rows: variantSales.pieces },
          ].map((g) => (
            <Card key={g.title} className="overflow-hidden">
              <div className="p-4 border-b font-bold">{g.title}</div>
              <div className="divide-y">
                {g.rows.map(([name, v]) => (
                  <div key={name} className="flex justify-between items-center p-3 text-sm gap-2">
                    <span className="text-muted-foreground truncate">{name}</span>
                    <span className="font-bold whitespace-nowrap">{v.qty} قطعة <span className="text-green-600 text-xs">({fmt(v.total, currency)})</span></span>
                  </div>
                ))}
                {g.rows.length === 0 && <p className="text-center text-muted-foreground py-6 text-sm">لا توجد بيانات</p>}
              </div>
            </Card>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Payment methods */}
        <Card className="overflow-hidden">
          <div className="p-4 border-b font-bold flex items-center gap-2">💳 توزيع طرق الدفع</div>
          <div className="p-4 space-y-2">
            {Object.entries(byPayMethod).map(([k, v]) => (
              <div key={k} className="flex justify-between items-center">
                <span className="text-muted-foreground">{methodLabels[k] || k}</span>
                <span className="font-bold text-primary">{fmt(v, currency)}</span>
              </div>
            ))}
            {Object.keys(byPayMethod).length === 0 && <p className="text-center text-muted-foreground py-4">لا توجد بيانات</p>}
          </div>
        </Card>

        {/* Top customers */}
        <Card className="overflow-hidden">
          <div className="p-4 border-b font-bold flex items-center gap-2"><Users className="h-4 w-4" /> أفضل العملاء</div>
          <div className="divide-y">
            {topCustomers.map(([name, total], i) => (
              <div key={name} className="flex justify-between items-center p-3 text-sm">
                <span className="text-muted-foreground">{i + 1}. {name}</span>
                <span className="font-bold text-green-600">{fmt(total, currency)}</span>
              </div>
            ))}
            {topCustomers.length === 0 && <p className="text-center text-muted-foreground py-8">لا توجد بيانات</p>}
          </div>
        </Card>
      </div>

      {/* Customer Debts */}
      {custDebts.length > 0 && (
        <Card className="overflow-hidden">
          <div className="p-4 border-b font-bold flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-4 w-4" /> أكبر الديون المستحقة (إجمالي: {fmt(totalDebt, currency)})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr className="text-right">
                  <th className="p-3">#</th><th className="p-3">العميل</th><th className="p-3">الباقي عليه</th><th className="p-3">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {custDebts.map((c, i) => (
                  <tr key={c.name} className="border-t">
                    <td className="p-3 text-muted-foreground">{i + 1}</td>
                    <td className="p-3 font-semibold">{c.name}</td>
                    <td className="p-3 font-bold text-destructive">{fmt(c.remaining, currency)}</td>
                    <td className="p-3"><Badge variant="destructive">⚠ دين</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Full inventory */}
      <Card className="overflow-hidden">
        <div className="p-4 border-b font-bold">📦 جرد المنتجات الكامل</div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 sticky top-0">
              <tr className="text-right">
                <th className="p-3">المنتج</th><th className="p-3">الفئة</th>
                <th className="p-3">المخزون</th><th className="p-3">سعر البيع</th>
                <th className="p-3">سعر التكلفة</th><th className="p-3">قيمة المخزون</th><th className="p-3">الحالة</th>
              </tr>
            </thead>
            <tbody>
              {(products as any[]).map((p: any) => (
                <tr key={p.id} className="border-t">
                  <td className="p-3 font-medium">{p.name}</td>
                  <td className="p-3"><Badge variant="outline">{p.category || "—"}</Badge></td>
                  <td className="p-3 text-center font-bold">{p.stock}</td>
                  <td className="p-3 text-primary">{fmt(p.sell_price, currency)}</td>
                  <td className="p-3 text-muted-foreground">{fmt(p.cost_price, currency)}</td>
                  <td className="p-3 font-semibold">{fmt(p.stock * Number(p.cost_price), currency)}</td>
                  <td className="p-3">
                    <Badge variant={p.stock <= 0 ? "destructive" : p.stock <= (p.min_stock || 5) ? "outline" : "secondary"}>
                      {p.stock <= 0 ? "🚫 نفد" : p.stock <= (p.min_stock || 5) ? "⚠ منخفض" : "✓ متوفر"}
                    </Badge>
                  </td>
                </tr>
              ))}
              {(products as any[]).length === 0 && <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">لا توجد منتجات</td></tr>}
            </tbody>
            <tfoot className="bg-muted/50 font-bold border-t-2 sticky bottom-0">
              <tr>
                <td colSpan={5} className="p-3">إجمالي قيمة المخزون</td>
                <td className="p-3 text-purple-600">{fmt(stockValue, currency)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
}
