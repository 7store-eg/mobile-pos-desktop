import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Eye, ReceiptText, Trash2, TrendingDown, CheckCircle2, Wallet } from "lucide-react";
import { fmt, dateFmt } from "@/lib/format";
import { useStoreSettings } from "@/hooks/useStore";
import { deleteInvoiceOffline, getInvoices } from "@/lib/offlineDb";
import { logAudit } from "@/lib/auditLog";
import { toast } from "sonner";

export const Route = createFileRoute("/invoices/")({ component: InvoicesList });

function InvoicesList() {
  const qc = useQueryClient();
  const { data: store } = useStoreSettings();
  const { data = [] } = useQuery({ queryKey: ["invoices"], networkMode: "always", queryFn: getInvoices });
  const currency = store?.currency || "ج.م";
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "paid" | "unpaid">("all");

  const filtered = useMemo(() => {
    const s = search.toLowerCase();
    return (data as any[]).filter((inv: any) => {
      const rem = Math.max(0, Number(inv.total) - Number(inv.paid));
      const matchSearch = !s || String(inv.invoice_number).includes(s) || inv.customer_name?.toLowerCase().includes(s);
      const matchStatus = statusFilter === "all" || (statusFilter === "paid" && rem === 0) || (statusFilter === "unpaid" && rem > 0);
      return matchSearch && matchStatus;
    });
  }, [data, search, statusFilter]);

  const totalAll = (data as any[]).reduce((s: number, i: any) => s + Number(i.total), 0);
  const totalPaid = (data as any[]).reduce((s: number, i: any) => s + Number(i.paid), 0);
  const totalRemaining = (data as any[]).reduce((s: number, i: any) => s + Math.max(0, Number(i.total) - Number(i.paid)), 0);

  const deleteInvoice = async (id: string) => {
    if (!confirm("حذف الفاتورة نهائياً؟")) return;
    const inv = (data as any[]).find((i: any) => i.id === id);
    await deleteInvoiceOffline(id);
    await logAudit({ entity: "invoice", entityId: id, action: "delete", summary: `حذف فاتورة #${inv?.invoice_number || id}`, before: inv });
    toast.success("تم حذف الفاتورة");
    qc.invalidateQueries({ queryKey: ["invoices"] });
  };

  const methodLabel: Record<string, string> = {
    cash: "💵 نقدي", card: "💳 بطاقة", transfer: "📲 تحويل",
    installment: "🗓 تقسيط", debt: "⚠️ مديونية",
  };

  return (
    <div className="p-4 space-y-4 max-w-6xl mx-auto">
      <h1 className="text-2xl font-bold flex items-center gap-2"><ReceiptText /> الفواتير</h1>

      {/* Summary */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "إجمالي الفواتير", val: fmt(totalAll, currency), icon: Wallet, color: "text-primary" },
          { label: "إجمالي المحصّل", val: fmt(totalPaid, currency), icon: CheckCircle2, color: "text-green-600" },
          { label: "إجمالي الباقي", val: fmt(totalRemaining, currency), icon: TrendingDown, color: totalRemaining > 0 ? "text-destructive" : "text-green-600" },
        ].map(s => (
          <Card key={s.label} className="p-4 flex items-center gap-3">
            <s.icon className={`h-8 w-8 ${s.color}`} />
            <div>
              <div className={`text-xl font-bold ${s.color}`}>{s.val}</div>
              <div className="text-xs text-muted-foreground">{s.label}</div>
            </div>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        <Input
          className="max-w-xs"
          placeholder="🔍 بحث برقم الفاتورة أو اسم العميل..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        {(["all", "paid", "unpaid"] as const).map(s => (
          <Button key={s} size="sm" variant={statusFilter === s ? "default" : "outline"}
            onClick={() => setStatusFilter(s)}>
            {s === "all" ? "الكل" : s === "paid" ? "✓ مدفوعة" : "⚠ فيها باقي"}
          </Button>
        ))}
        <span className="text-sm text-muted-foreground self-center">{filtered.length} فاتورة</span>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50">
            <tr className="text-right">
              <th className="p-3">رقم</th>
              <th className="p-3">العميل</th>
              <th className="p-3">التاريخ</th>
              <th className="p-3">الإجمالي</th>
              <th className="p-3">المدفوع</th>
              <th className="p-3 text-destructive">الباقي</th>
              <th className="p-3">طريقة الدفع</th>
              <th className="p-3">الحالة</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((inv: any) => {
              const rem = Math.max(0, Number(inv.total) - Number(inv.paid));
              return (
                <tr key={inv.id} className="border-t hover:bg-muted/30">
                  <td className="p-3 font-bold">
                    #{inv.invoice_number}
                    {inv.is_manual && <span className="text-xs text-purple-400 mr-1">📋</span>}
                  </td>
                  <td className="p-3">{inv.customer_name || <span className="text-muted-foreground">نقدي</span>}</td>
                  <td className="p-3 text-muted-foreground">{dateFmt(inv.created_at)}</td>
                  <td className="p-3 font-bold text-primary">{fmt(inv.total, currency)}</td>
                  <td className="p-3 text-green-600 font-semibold">{fmt(inv.paid, currency)}</td>
                  <td className="p-3">
                    {rem > 0
                      ? <span className="text-destructive font-bold">{fmt(rem, currency)}</span>
                      : <span className="text-green-600">—</span>}
                  </td>
                  <td className="p-3 text-xs">{methodLabel[inv.payment_method] || inv.payment_method}</td>
                  <td className="p-3">
                    <Badge variant={rem === 0 ? "secondary" : "destructive"}>
                      {rem === 0 ? "✓ مدفوعة" : "⚠ باقي"}
                    </Badge>
                  </td>
                  <td className="p-3 flex gap-1">
                    <Button asChild size="sm" variant="outline">
                      <Link to="/invoices/$id" params={{ id: inv.id }}><Eye className="h-4 w-4 ml-1" /> عرض</Link>
                    </Button>
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => deleteInvoice(inv.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={9} className="p-12 text-center text-muted-foreground">لا توجد فواتير</td></tr>
            )}
          </tbody>
          {filtered.length > 0 && (
            <tfoot className="bg-muted/50 font-bold border-t-2 text-sm">
              <tr>
                <td colSpan={3} className="p-3">الإجمالي</td>
                <td className="p-3 text-primary">{fmt(filtered.reduce((s: number, i: any) => s + Number(i.total), 0), currency)}</td>
                <td className="p-3 text-green-600">{fmt(filtered.reduce((s: number, i: any) => s + Number(i.paid), 0), currency)}</td>
                <td className="p-3 text-destructive">{fmt(filtered.reduce((s: number, i: any) => s + Math.max(0, Number(i.total) - Number(i.paid)), 0), currency)}</td>
                <td colSpan={3}></td>
              </tr>
            </tfoot>
          )}
        </table>
      </Card>
    </div>
  );
}
