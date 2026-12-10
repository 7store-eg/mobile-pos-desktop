import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { getDamagedGoods, addDamagedGoods, deleteDamagedGoods, getProducts } from "@/lib/offlineDb";
import { logAudit } from "@/lib/auditLog";
import { getCurrentEmployee } from "@/lib/permissions";
import { PackageX, Plus, Trash2, CalendarDays, User } from "lucide-react";

export const Route = createFileRoute("/damaged-goods")({ component: DamagedGoodsPage });

function DamagedGoodsPage() {
  const qc = useQueryClient();
  const { data: entries = [] } = useQuery({ queryKey: ["damaged_goods"], queryFn: getDamagedGoods, staleTime: 0 });
  const { data: products = [] } = useQuery({ queryKey: ["products"], queryFn: getProducts, staleTime: 0 });

  const [open, setOpen] = useState(false);
  const [productId, setProductId] = useState<string>("__manual");
  const [manualName, setManualName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");

  const addMut = useMutation({
    mutationFn: async () => {
      const emp = getCurrentEmployee();
      const product = products.find((p: any) => p.id === productId);
      const name = product ? product.name : manualName.trim();
      if (!name) throw new Error("اختر منتج أو اكتب اسمه");
      if (!reason.trim()) throw new Error("اكتب السبب");
      const row = await addDamagedGoods({
        product_id: product?.id || null,
        product_name: name,
        quantity: Number(quantity) || 1,
        reason: reason.trim(),
        employee_name: emp ? emp.name : "غير محدد",
      });
      await logAudit({
        entity: "product", entityId: row.id, action: "delete",
        summary: `تسجيل تالف: ${name} (${row.quantity}) - ${reason.trim()}`,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["damaged_goods"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      toast.success("تم تسجيل المنتج التالف وخصمه من المخزون");
      setOpen(false); setProductId("__manual"); setManualName(""); setQuantity("1"); setReason("");
    },
    onError: (e: any) => toast.error(e.message),
  });

  const delMut = useMutation({
    mutationFn: (id: string) => deleteDamagedGoods(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["damaged_goods"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      toast.success("تم الحذف وإرجاع الكمية للمخزون");
    },
  });

  const totalQty = useMemo(() => entries.reduce((s: number, e: any) => s + Number(e.quantity), 0), [entries]);

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <PackageX className="text-primary h-6 w-6" /> المنتجات التالفة <Badge>{entries.length}</Badge>
        </h1>
        <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4 ml-1" /> تسجيل تالف</Button>
      </div>

      <Card className="p-4 border-red-200 bg-red-50 dark:bg-red-950 flex items-center justify-between">
        <span className="text-sm text-muted-foreground">إجمالي القطع التالفة المسجلة</span>
        <span className="text-2xl font-bold text-red-600">{totalQty}</span>
      </Card>

      <div className="space-y-2">
        {entries.length === 0 && <Card className="p-12 text-center text-muted-foreground">لا توجد منتجات تالفة مسجلة</Card>}
        {entries.map((e: any) => (
          <Card key={e.id} className="p-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-bold">{e.product_name} <span className="text-red-500">× {e.quantity}</span></div>
              <div className="text-sm text-muted-foreground mt-0.5">{e.reason}</div>
              <div className="text-xs text-muted-foreground flex gap-3 mt-1">
                <span className="flex items-center gap-1"><User className="h-3 w-3" />{e.employee_name}</span>
                <span className="flex items-center gap-1">
                  <CalendarDays className="h-3 w-3" />
                  {new Date(e.created_at).toLocaleDateString("ar-EG-u-nu-latn", { year: "numeric", month: "short", day: "numeric" })}
                </span>
              </div>
            </div>
            <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive shrink-0"
              onClick={() => { if (confirm("حذف السجل وإرجاع الكمية للمخزون؟")) delMut.mutate(e.id); }}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </Card>
        ))}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>تسجيل منتج تالف</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>المنتج</Label>
              <Select value={productId} onValueChange={setProductId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__manual">صنف يدوي (مش موجود بالمخزون)</SelectItem>
                  {products.map((p: any) => <SelectItem key={p.id} value={p.id}>{p.name} (متاح: {p.stock})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {productId === "__manual" && (
              <div><Label>اسم الصنف</Label><Input value={manualName} onChange={e => setManualName(e.target.value)} /></div>
            )}
            <div><Label>الكمية</Label><Input type="number" min="1" value={quantity} onChange={e => setQuantity(e.target.value)} /></div>
            <div><Label>السبب</Label><Textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} placeholder="كسر، انتهاء صلاحية، تلف أثناء النقل..." /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>إلغاء</Button>
            <Button onClick={() => addMut.mutate()} disabled={addMut.isPending}>حفظ</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
