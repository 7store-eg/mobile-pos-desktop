import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { fmt } from "@/lib/format";
import { useStoreSettings } from "@/hooks/useStore";
import { getInvoices, recordPayment } from "@/lib/offlineDb";
import { logAudit } from "@/lib/auditLog";
import { CalendarClock, AlertTriangle, CheckCircle2, Wallet, User } from "lucide-react";

export const Route = createFileRoute("/installments")({ component: InstallmentsPage });

function InstallmentsPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data: store } = useStoreSettings();
  const currency = store?.currency || "ج.م";
  const { data: invoices = [] } = useQuery({ queryKey: ["invoices"], queryFn: getInvoices, staleTime: 0 });

  const [tab, setTab] = useState<"active" | "overdue" | "done">("active");
  const [payModal, setPayModal] = useState<any>(null);
  const [payAmount, setPayAmount] = useState("");

  const installments = useMemo(() => invoices.filter((i: any) => !i.deleted_at && i.is_installment), [invoices]);

  const today = new Date();
  const withStatus = installments.map((i: any) => {
    const remaining = Math.max(0, Number(i.total) - Number(i.paid));
    const overdue = !!i.due_date && new Date(i.due_date) < today && remaining > 0;
    const done = remaining === 0;
    return { ...i, remaining, overdue, done };
  });

  const active = withStatus.filter((i: any) => !i.done && !i.overdue);
  const overdue = withStatus.filter((i: any) => i.overdue);
  const done = withStatus.filter((i: any) => i.done);
  const tabLists: Record<string, any[]> = { active, overdue, done };

  const totalRemaining = withStatus.reduce((s: number, i: any) => s + i.remaining, 0);
  const totalMonthly = installments.reduce((s: number, i: any) => s + Number(i.installment_monthly || 0), 0);

  const payMut = useMutation({
    mutationFn: ({ invoiceId, amount }: any) => recordPayment(invoiceId, amount),
    onSuccess: (data, vars) => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      logAudit({ entity: "payment", entityId: vars.invoiceId, action: "payment", summary: `سداد قسط ${fmt(vars.amount, currency)} لفاتورة #${data?.invoice_number}` });
      toast.success("تم تسجيل السداد");
      setPayModal(null); setPayAmount("");
    },
  });

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-4">
      <h1 className="text-2xl font-bold flex items-center gap-2">
        <CalendarClock className="text-primary h-6 w-6" /> الأقساط <Badge>{installments.length}</Badge>
      </h1>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <Card className="p-4 border-red-200 border-r-4">
          <AlertTriangle className="h-5 w-5 text-red-500 mb-1" />
          <div className="text-2xl font-bold text-red-500">{overdue.length}</div>
          <div className="text-xs text-muted-foreground">أقساط متأخرة</div>
        </Card>
        <Card className="p-4 border-primary/40 border-r-4">
          <Wallet className="h-5 w-5 text-primary mb-1" />
          <div className="text-xl font-bold text-primary">{fmt(totalRemaining, currency)}</div>
          <div className="text-xs text-muted-foreground">إجمالي المتبقي</div>
        </Card>
        <Card className="p-4 border-green-200 border-r-4">
          <CheckCircle2 className="h-5 w-5 text-green-500 mb-1" />
          <div className="text-2xl font-bold text-green-600">{done.length}</div>
          <div className="text-xs text-muted-foreground">مكتملة السداد</div>
        </Card>
      </div>

      <div className="flex gap-2 flex-wrap">
        {[
          { key: "active", label: "جارية", count: active.length },
          { key: "overdue", label: "⚠️ متأخرة", count: overdue.length },
          { key: "done", label: "مكتملة", count: done.length },
        ].map(t => (
          <button key={t.key} onClick={() => setTab(t.key as any)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-all ${tab === t.key ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}>
            {t.label} ({t.count})
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {tabLists[tab].length === 0 && <Card className="p-12 text-center text-muted-foreground">لا توجد فواتير تقسيط في هذا القسم</Card>}
        {tabLists[tab].map((i: any) => (
          <Card key={i.id} className={`p-3 ${i.overdue ? "border-red-300" : ""}`}>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="min-w-0 cursor-pointer" onClick={() => nav({ to: "/invoices/$id", params: { id: i.id } })}>
                <div className="font-bold flex items-center gap-2">
                  فاتورة #{i.invoice_number}
                  {i.overdue && <Badge variant="destructive" className="text-xs">متأخرة</Badge>}
                  {i.done && <Badge className="bg-green-100 text-green-700 text-xs">مكتملة</Badge>}
                </div>
                <div className="text-sm text-muted-foreground flex items-center gap-1 mt-0.5">
                  <User className="h-3 w-3" /> {i.customer_name || "بدون اسم"}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {i.installment_months ? `${i.installment_months} قسط` : ""} {i.installment_monthly ? `× ${fmt(i.installment_monthly, currency)}/شهر` : ""}
                  {i.due_date && ` — الاستحقاق: ${new Date(i.due_date).toLocaleDateString("ar-EG-u-nu-latn")}`}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right text-sm">
                  <div>الإجمالي: <b>{fmt(i.total, currency)}</b></div>
                  <div className={i.remaining > 0 ? "text-red-500" : "text-green-600"}>المتبقي: {fmt(i.remaining, currency)}</div>
                </div>
                {i.remaining > 0 && (
                  <Button size="sm" onClick={() => { setPayModal(i); setPayAmount(String(i.installment_monthly || i.remaining)); }}>
                    سداد قسط
                  </Button>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Dialog open={!!payModal} onOpenChange={o => { if (!o) setPayModal(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>سداد قسط — فاتورة #{payModal?.invoice_number}</DialogTitle></DialogHeader>
          <div>
            <Label>المبلغ</Label>
            <Input type="number" min="0" max={payModal?.remaining} value={payAmount} onChange={e => setPayAmount(e.target.value)} autoFocus />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayModal(null)}>إلغاء</Button>
            <Button onClick={() => {
              const amt = Number(payAmount);
              if (!amt || amt <= 0) { toast.error("أدخل مبلغ صحيح"); return; }
              payMut.mutate({ invoiceId: payModal.id, amount: amt });
            }} disabled={payMut.isPending}>تأكيد السداد</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
