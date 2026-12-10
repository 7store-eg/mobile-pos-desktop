import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  TrendingUp, ShoppingCart, Package, AlertTriangle,
  DollarSign, Receipt, Undo2, ArrowLeft,
} from "lucide-react";
import { fmt } from "@/lib/format";
import { useStoreSettings } from "@/hooks/useStore";
import { getInvoiceItemsAll, getInvoices, getProducts, getPurchases, getSuppliers } from "@/lib/offlineDb";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
  BarChart, Bar,
} from "recharts";

export const Route = createFileRoute("/dashboard")({ component: Dashboard });

function Dashboard() {
  const { data: store } = useStoreSettings();
  const currency = store?.currency || "ج.م";

  const { data: products = [] } = useQuery({
    queryKey: ["products"],
    networkMode: "always",
    queryFn: getProducts,
  });
  const { data: invoices = [] } = useQuery({
    queryKey: ["invoices"],
    networkMode: "always",
    queryFn: getInvoices,
  });
  const { data: items = [] } = useQuery({
    queryKey: ["invoice_items_all"],
    networkMode: "always",
    queryFn: getInvoiceItemsAll,
  });
  const { data: purchases = [] } = useQuery({
    queryKey: ["purchases"],
    networkMode: "always",
    queryFn: getPurchases,
  });
  const { data: suppliers = [] } = useQuery({
    queryKey: ["suppliers"],
    networkMode: "always",
    queryFn: getSuppliers,
  });

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);

  const todayInvs = invoices.filter((i: any) => new Date(i.created_at) >= today);
  const monthInvs = invoices.filter((i: any) => new Date(i.created_at) >= monthStart);
  const todaySales = todayInvs.reduce((s: number, i: any) => s + Number(i.total), 0);
  const monthSales = monthInvs.reduce((s: number, i: any) => s + Number(i.total), 0);
  const lowStock = products.filter((p: any) => p.stock <= p.min_stock);

  // Last 7 days sales chart
  const days = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (6 - idx));
    const next = new Date(d); next.setDate(next.getDate() + 1);
    const sales = invoices
      .filter((i: any) => { const t = new Date(i.created_at); return t >= d && t < next; })
      .reduce((s: number, i: any) => s + Number(i.total), 0);
    return { day: d.toLocaleDateString("ar-EG-u-nu-latn", { weekday: "short" }), sales };
  });

  // Top 5 products by sold quantity
  const productSales: Record<string, { name: string; qty: number; total: number }> = {};
  items.forEach((it: any) => {
    const key = it.product_name;
    if (!productSales[key]) productSales[key] = { name: key, qty: 0, total: 0 };
    productSales[key].qty += it.quantity;
    productSales[key].total += Number(it.total);
  });
  const topProducts = Object.values(productSales).sort((a, b) => b.qty - a.qty).slice(0, 5);

  const recent = invoices.slice(0, 6);

  const monthPurchases = purchases.filter((p: any) => new Date(p.created_at) >= monthStart);
  const monthPurchasesTotal = monthPurchases.reduce((s: number, p: any) => s + Number(p.total), 0);

  const kpis = [
    { label: "مبيعات اليوم", value: fmt(todaySales, currency), icon: DollarSign, gradient: "bg-gradient-success", sub: `${todayInvs.length} فاتورة` },
    { label: "مبيعات الشهر", value: fmt(monthSales, currency), icon: TrendingUp, gradient: "bg-gradient-primary", sub: `${monthInvs.length} فاتورة` },
    { label: "مشتريات الشهر", value: fmt(monthPurchasesTotal, currency), icon: Receipt, gradient: "bg-gradient-warning", sub: `${monthPurchases.length} فاتورة شراء` },
    { label: "إجمالي المنتجات", value: products.length, icon: Package, gradient: "bg-gradient-warning", sub: `${products.reduce((s: number, p: any) => s + p.stock, 0)} قطعة` },
    { label: "تنبيه نقص مخزون", value: lowStock.length, icon: AlertTriangle, gradient: "bg-gradient-danger", sub: lowStock.length ? "يحتاج إعادة طلب" : "المخزون جيد" },
    { label: "عدد الموردين", value: suppliers.length, icon: ShoppingCart, gradient: "bg-gradient-primary", sub: `${purchases.length} فاتورة شراء إجمالي` },
  ];

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-[1600px] mx-auto">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">لوحة التحكم</h1>
          <p className="text-sm text-muted-foreground mt-1">ملخص أداء المحل اليوم</p>
        </div>
        <Button asChild className="bg-gradient-primary text-primary-foreground hover:opacity-90">
          <Link to="/"><ShoppingCart className="h-4 w-4" /> فتح الكاشير</Link>
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <Card key={k.label} className="p-5 shadow-card border-0 overflow-hidden relative">
            <div className={`${k.gradient} absolute -top-6 -left-6 h-24 w-24 rounded-full opacity-15`} />
            <div className="flex items-start justify-between relative">
              <div>
                <div className="text-sm text-muted-foreground font-medium">{k.label}</div>
                <div className="text-2xl md:text-3xl font-bold mt-2">{k.value}</div>
                <div className="text-xs text-muted-foreground mt-1">{k.sub}</div>
              </div>
              <div className={`${k.gradient} text-white rounded-xl p-3 shadow-elevated`}>
                <k.icon className="h-5 w-5" />
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-5 lg:col-span-2 shadow-card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-lg">مبيعات آخر 7 أيام</h2>
            <Badge variant="secondary">{currency}</Badge>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={days}>
                <defs>
                  <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(220 80% 55%)" stopOpacity={0.4} />
                    <stop offset="100%" stopColor="hsl(220 80% 55%)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                <XAxis dataKey="day" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                <Area type="monotone" dataKey="sales" stroke="hsl(220 80% 55%)" strokeWidth={2} fill="url(#g1)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5 shadow-card">
          <h2 className="font-bold text-lg mb-4">الأكثر مبيعاً</h2>
          {topProducts.length === 0 ? (
            <div className="text-center text-muted-foreground py-10 text-sm">لا توجد بيانات بعد</div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topProducts} layout="vertical" margin={{ right: 12 }}>
                  <XAxis type="number" hide />
                  <YAxis dataKey="name" type="category" width={90} fontSize={11} tick={{ textAnchor: "end" }} />
                  <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                  <Bar dataKey="qty" fill="hsl(220 80% 55%)" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Recent invoices + Low stock */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="shadow-card overflow-hidden">
          <div className="p-4 border-b flex items-center justify-between">
            <h2 className="font-bold flex items-center gap-2"><Receipt className="h-4 w-4" /> آخر الفواتير</h2>
            <Button asChild variant="ghost" size="sm"><Link to="/invoices">الكل <ArrowLeft className="h-3 w-3" /></Link></Button>
          </div>
          {recent.length === 0 ? (
            <div className="p-10 text-center text-muted-foreground text-sm">لا توجد فواتير</div>
          ) : (
            <div className="divide-y">
              {recent.map((inv: any) => (
                <Link key={inv.id} to="/invoices/$id" params={{ id: inv.id }} className="flex items-center justify-between p-4 hover:bg-muted/50 transition">
                  <div>
                    <div className="font-semibold">#{inv.invoice_number}</div>
                    <div className="text-xs text-muted-foreground">{inv.customer_name || "بدون اسم"} · {new Date(inv.created_at).toLocaleString("ar-EG-u-nu-latn")}</div>
                  </div>
                  <div className="text-left">
                    <div className="font-bold text-primary">{fmt(inv.total, currency)}</div>
                    {inv.is_installment && <Badge variant="outline" className="text-xs">تقسيط</Badge>}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card className="shadow-card overflow-hidden">
          <div className="p-4 border-b flex items-center justify-between">
            <h2 className="font-bold flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-warning" /> نقص في المخزون</h2>
            <Button asChild variant="ghost" size="sm"><Link to="/products">إدارة <ArrowLeft className="h-3 w-3" /></Link></Button>
          </div>
          {lowStock.length === 0 ? (
            <div className="p-10 text-center text-muted-foreground text-sm">المخزون بحالة جيدة 👍</div>
          ) : (
            <div className="divide-y max-h-80 overflow-auto">
              {lowStock.slice(0, 10).map((p: any) => (
                <div key={p.id} className="flex items-center justify-between p-4">
                  <div>
                    <div className="font-medium">{p.name}</div>
                    <div className="text-xs text-muted-foreground">{p.category || "بدون فئة"}</div>
                  </div>
                  <Badge variant={p.stock === 0 ? "destructive" : "outline"}>
                    {p.stock} / {p.min_stock}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="p-5 shadow-card flex items-center justify-between flex-wrap gap-3 bg-gradient-primary text-primary-foreground border-0">
        <div className="flex items-center gap-3">
          <Undo2 className="h-6 w-6" />
          <div>
            <div className="font-bold">المرتجعات</div>
            <div className="text-xs opacity-90">إدارة كاملة لمرتجعات العملاء</div>
          </div>
        </div>
        <Button asChild variant="secondary"><Link to="/returns">فتح المرتجعات <ArrowLeft className="h-4 w-4" /></Link></Button>
      </Card>
    </div>
  );
}
