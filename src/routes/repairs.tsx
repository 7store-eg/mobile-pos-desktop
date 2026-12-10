import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { getRepairs, saveRepair, deleteRepair, repairRef } from "@/lib/offlineDb";
import { logAudit } from "@/lib/auditLog";
import { useStoreSettings } from "@/hooks/useStore";
import { fmt } from "@/lib/format";
import { Wrench, Plus, Pencil, Trash2, Search, Printer, Smartphone, CheckCircle2 } from "lucide-react";

export const Route = createFileRoute("/repairs")({ component: RepairsPage });

const STATUS: Record<string, { label: string; cls: string }> = {
  received: { label: "مستلم", cls: "bg-blue-100 text-blue-700 border-blue-200" },
  in_repair: { label: "في الصيانة", cls: "bg-amber-100 text-amber-700 border-amber-200" },
  ready: { label: "جاهز", cls: "bg-green-100 text-green-700 border-green-200" },
  delivered: { label: "تم التسليم", cls: "bg-muted text-muted-foreground" },
};

const empty = {
  customer_name: "", customer_phone: "", device_name: "", serial_code: "",
  fault: "", notes: "", status: "received", price: 0, deposit: 0,
};

function RepairsPage() {
  const qc = useQueryClient();
  const { data: store } = useStoreSettings();
  const { data: repairs = [] } = useQuery({ queryKey: ["repairs"], queryFn: getRepairs, staleTime: 0 });
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [form, setForm] = useState<any>(empty);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");

  const f = (k: string, v: any) => setForm((p: any) => ({ ...p, [k]: v }));

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (repairs as any[]).filter((r) => {
      if (filter !== "all" && r.status !== filter) return false;
      if (!q) return true;
      return [r.customer_name, r.customer_phone, r.device_name, r.serial_code, r.fault, repairRef(r)]
        .some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [repairs, filter, search]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: (repairs as any[]).length, received: 0, in_repair: 0, ready: 0, delivered: 0 };
    (repairs as any[]).forEach((r) => { c[r.status] = (c[r.status] || 0) + 1; });
    return c;
  }, [repairs]);

  const save = useMutation({
    mutationFn: async () => {
      if (!form.customer_name.trim()) throw new Error("اكتب اسم العميل");
      if (!form.device_name.trim()) throw new Error("اكتب نوع الجهاز");
      if (!form.fault.trim()) throw new Error("اكتب العطل");
      const payload = {
        ...form,
        price: Number(form.price) || 0,
        deposit: Number(form.deposit) || 0,
      };
      const row = await saveRepair(payload, edit?.id);
      await logAudit({
        entity: "product", entityId: row.id, action: edit ? "update" : "create",
        summary: `${edit ? "تعديل" : "استلام"} جهاز صيانة: ${payload.device_name} - ${payload.customer_name}`,
      });
      return row;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["repairs"] });
      toast.success(edit ? "تم تحديث التذكرة" : "تم استلام الجهاز");
      setOpen(false); setEdit(null); setForm(empty);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const del = useMutation({
    mutationFn: (id: string) => deleteRepair(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["repairs"] }); toast.success("تم حذف التذكرة"); },
  });

  const setStatus = useMutation({
    mutationFn: async ({ row, status }: any) => saveRepair({ status }, row.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["repairs"] }); toast.success("تم تغيير الحالة"); },
  });

  const openNew = () => { setEdit(null); setForm(empty); setOpen(true); };
  const openEdit = (row: any) => {
    setEdit(row);
    setForm({ ...empty, ...row, price: row.price || 0, deposit: row.deposit || 0 });
    setOpen(true);
  };

  const printTicket = (row: any) => {
    const css = `body{font-family:system-ui,Arial;padding:8px;width:72mm;direction:rtl}
      h2{font-size:16px;margin:0 0 6px;text-align:center}
      .row{display:flex;justify-content:space-between;font-size:12px;margin:3px 0;gap:8px}
      .b{font-weight:700}.hr{border-top:1px dashed #000;margin:6px 0}
      .big{font-size:14px;text-align:center;font-weight:700;letter-spacing:1px}`;
    const html = `<html dir="rtl"><head><meta charset="utf-8"><style>${css}</style></head><body>
      <h2>${store?.store_name || "المحل"}</h2>
      <div class="big">تذكرة صيانة ${repairRef(row)}</div>
      <div class="hr"></div>
      <div class="row"><span>العميل</span><span class="b">${row.customer_name || ""}</span></div>
      ${row.customer_phone ? `<div class="row"><span>الهاتف</span><span class="b">${row.customer_phone}</span></div>` : ""}
      <div class="row"><span>الجهاز</span><span class="b">${row.device_name || ""}</span></div>
      ${row.serial_code ? `<div class="row"><span>السيريال</span><span class="b">${row.serial_code}</span></div>` : ""}
      <div class="row"><span>العطل</span><span class="b">${row.fault || ""}</span></div>
      <div class="row"><span>الحالة</span><span class="b">${STATUS[row.status]?.label || row.status}</span></div>
      <div class="row"><span>السعر</span><span class="b">${fmt(Number(row.price) || 0, store?.currency)}</span></div>
      <div class="row"><span>المقدم</span><span class="b">${fmt(Number(row.deposit) || 0, store?.currency)}</span></div>
      <div class="hr"></div>
      <div class="row"><span>التاريخ</span><span>${new Date(row.created_at).toLocaleDateString("ar-EG")}</span></div>
      <p style="font-size:11px;text-align:center;margin-top:8px">احتفظ بالتذكرة لاستلام الجهاز</p>
      </body></html>`;
    const w = window.open("", "_blank", "width=340,height=600");
    if (!w) { toast.error("المتصفح منع نافذة الطباعة"); return; }
    w.document.open(); w.document.write(html); w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch {} }, 300);
  };

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Wrench className="text-primary h-6 w-6" /> الصيانة <Badge>{counts.all}</Badge>
        </h1>
        <Button onClick={openNew}><Plus className="h-4 w-4 ml-1" /> استلام جهاز</Button>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {[["all", "الكل"], ["received", "مستلم"], ["in_repair", "في الصيانة"], ["ready", "جاهز"], ["delivered", "تم التسليم"]].map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-sm transition-colors ${filter === k ? "bg-primary text-primary-foreground border-primary" : "bg-background hover:bg-muted"}`}>
            {l} {counts[k] ? <span className="opacity-70">({counts[k]})</span> : null}
          </button>
        ))}
      </div>

      <div className="relative">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث باسم العميل، الهاتف، الجهاز، رقم التذكرة" className="pr-9" />
      </div>

      {list.length === 0 ? (
        <Card className="p-10 text-center text-muted-foreground">
          <Smartphone className="h-10 w-10 mx-auto mb-2 opacity-40" />
          لا توجد تذاكر صيانة
        </Card>
      ) : (
        <div className="space-y-2">
          {list.map((row: any) => (
            <Card key={row.id} className="p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold">{repairRef(row)}</span>
                    <Badge variant="outline" className={STATUS[row.status]?.cls}>{STATUS[row.status]?.label || row.status}</Badge>
                    <span className="text-sm font-medium">{row.customer_name}</span>
                    {row.customer_phone ? <span className="text-xs text-muted-foreground" dir="ltr">{row.customer_phone}</span> : null}
                  </div>
                  <div className="text-sm mt-1">{row.device_name}{row.serial_code ? ` - ${row.serial_code}` : ""}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{row.fault}</div>
                  <div className="text-xs mt-1 flex gap-3 flex-wrap">
                    <span>السعر: <b>{fmt(Number(row.price) || 0, store?.currency)}</b></span>
                    <span>المقدم: <b>{fmt(Number(row.deposit) || 0, store?.currency)}</b></span>
                    <span className="text-muted-foreground">{new Date(row.created_at).toLocaleDateString("ar-EG")}</span>
                  </div>
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <div className="flex gap-1">
                    <Button size="icon" variant="ghost" className="h-8 w-8" title="تعديل" onClick={() => openEdit(row)}><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" title="طباعة التذكرة" onClick={() => printTicket(row)}><Printer className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" title="حذف" onClick={() => del.mutate(row.id)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                  {row.status !== "delivered" && (
                    <Button size="sm" variant="outline" className="h-8 text-xs"
                      onClick={() => setStatus.mutate({ row, status: row.status === "received" ? "in_repair" : row.status === "in_repair" ? "ready" : "delivered" })}>
                      <CheckCircle2 className="h-3.5 w-3.5 ml-1" />
                      {row.status === "received" ? "ابدأ الصيانة" : row.status === "in_repair" ? "جاهز" : "تم التسليم"}
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setEdit(null); setForm(empty); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{edit ? `تعديل تذكرة ${repairRef(edit)}` : "استلام جهاز للصيانة"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>اسم العميل *</Label><Input value={form.customer_name} onChange={(e) => f("customer_name", e.target.value)} /></div>
            <div><Label>الهاتف</Label><Input value={form.customer_phone} onChange={(e) => f("customer_phone", e.target.value)} dir="ltr" inputMode="tel" /></div>
            <div><Label>الجهاز *</Label><Input value={form.device_name} onChange={(e) => f("device_name", e.target.value)} placeholder="مثال: Huawei Y9" /></div>
            <div><Label>السيريال / IMEI (اختياري)</Label><Input value={form.serial_code} onChange={(e) => f("serial_code", e.target.value)} dir="ltr" /></div>
            <div className="col-span-2"><Label>العطل *</Label><Textarea value={form.fault} onChange={(e) => f("fault", e.target.value)} rows={2} placeholder="مثال: الشاشة مكسورة" /></div>
            <div className="col-span-2"><Label>ملاحظات (اختياري)</Label><Textarea value={form.notes} onChange={(e) => f("notes", e.target.value)} rows={2} /></div>
            <div>
              <Label>الحالة</Label>
              <Select value={form.status} onValueChange={(v) => f("status", v)}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="received">مستلم</SelectItem>
                  <SelectItem value="in_repair">في الصيانة</SelectItem>
                  <SelectItem value="ready">جاهز</SelectItem>
                  <SelectItem value="delivered">تم التسليم</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div><Label>السعر</Label><Input type="number" inputMode="decimal" value={form.price} onChange={(e) => f("price", e.target.value)} /></div>
              <div><Label>المقدم</Label><Input type="number" inputMode="decimal" value={form.deposit} onChange={(e) => f("deposit", e.target.value)} /></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>إلغاء</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>حفظ</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
