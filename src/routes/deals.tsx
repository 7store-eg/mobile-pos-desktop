import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { getDeals, saveDeal, deleteDeal, getProducts, createInvoiceOffline } from "@/lib/offlineDb";
import { logAudit } from "@/lib/auditLog";
import { useStoreSettings } from "@/hooks/useStore";
import { fmt } from "@/lib/format";
import { ShoppingBag, Repeat, Plus, Trash2, Smartphone, ArrowLeftRight } from "lucide-react";

export const Route = createFileRoute("/deals")({ component: DealsPage });

const KIND: Record<string, { label: string; cls: string }> = {
  buy: { label: "شراء من عميل", cls: "bg-blue-100 text-blue-700 border-blue-200" },
  trade_in: { label: "استبدال", cls: "bg-purple-100 text-purple-700 border-purple-200" },
};

const emptyDevice = {
  brand: "", model: "", storage_ram: "", color: "", condition: "used", serial_code: "", price: 0,
};

function DealsPage() {
  const qc = useQueryClient();
  const { data: store } = useStoreSettings();
  const { data: deals = [] } = useQuery({ queryKey: ["deals"], queryFn: getDeals, staleTime: 0 });
  const { data: products = [] } = useQuery({ queryKey: ["products"], queryFn: getProducts, staleTime: 0 });

  const [mode, setMode] = useState<"buy" | "trade_in" | null>(null);
  const [party, setParty] = useState({ name: "", phone: "" });
  const [oldDev, setOldDev] = useState<any>(emptyDevice);
  const [notes, setNotes] = useState("");
  const [newId, setNewId] = useState<string>("");
  const [salePrice, setSalePrice] = useState<string>("");

  const f = (k: string, v: any) => setOldDev((p: any) => ({ ...p, [k]: v }));

  const sellable = useMemo(
    () => (products as any[]).filter((p) => !p.has_variants && Number(p.stock) > 0),
    [products]
  );
  const newProduct: any = (products as any[]).find((p) => p.id === newId);
  const tradeValue = Number(oldDev.price) || 0;
  const sell = Number(salePrice) || 0;
  const cashDiff = Math.max(0, sell - tradeValue);

  const reset = () => {
    setMode(null); setParty({ name: "", phone: "" }); setOldDev(emptyDevice); setNotes(""); setNewId(""); setSalePrice("");
  };

  const saveBuy = useMutation({
    mutationFn: async () => {
      if (!party.name.trim()) throw new Error("اكتب اسم اللي باع الجهاز");
      if (!oldDev.brand.trim() && !oldDev.model.trim()) throw new Error("اكتب نوع الجهاز");
      if (!tradeValue) throw new Error("اكتب السعر المدفوع");
      const row = await saveDeal({
        kind: "buy", party_name: party.name.trim(), party_phone: party.phone.trim() || null,
        brand: oldDev.brand.trim(), model: oldDev.model.trim(), storage_ram: oldDev.storage_ram.trim(),
        color: oldDev.color.trim(), condition: oldDev.condition, serial_code: oldDev.serial_code.trim(),
        price: tradeValue, notes: notes.trim() || null,
      });
      await logAudit({ entity: "product", entityId: row.id, action: "create", summary: `شراء جهاز: ${row.brand} ${row.model} من ${row.party_name}` });
      return row;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["deals"] }); qc.invalidateQueries({ queryKey: ["products"] }); toast.success("تم تسجيل الشراء ودخل المخزون"); reset(); },
    onError: (e: any) => toast.error(e.message),
  });

  const saveTrade = useMutation({
    mutationFn: async () => {
      if (!party.name.trim()) throw new Error("اكتب اسم العميل");
      if (!newId) throw new Error("اختر الجهاز الجديد");
      if (!sell) throw new Error("اكتب سعر بيع الجهاز الجديد");
      if (tradeValue > sell) throw new Error("قيمة الاستبدال أكبر من سعر الجهاز الجديد");
      const prod: any = newProduct;
      const inv = await createInvoiceOffline(
        {
          subtotal: sell, discount: 0, tax: 0, total: sell,
          paid: cashDiff + tradeValue, cash_paid: cashDiff,
          trade_in_value: tradeValue, doc_type: "trade_in",
          payment_method: "cash", status: "completed",
          customer_name: party.name.trim(), customer_phone: party.phone.trim() || null,
        },
        [{
          product_id: prod.id, product_name: prod.name, quantity: 1, unit_price: sell, total: sell,
          unit_label: prod.model || null, unit: prod.unit || "قطعة", stock_delta: 1, variant_id: null,
        }],
        products as any[]
      );
      const row = await saveDeal({
        kind: "trade_in", party_name: party.name.trim(), party_phone: party.phone.trim() || null,
        brand: oldDev.brand.trim(), model: oldDev.model.trim(), storage_ram: oldDev.storage_ram.trim(),
        color: oldDev.color.trim(), condition: oldDev.condition, serial_code: oldDev.serial_code.trim(),
        price: tradeValue, notes: notes.trim() || null, invoice_id: inv.id,
        new_product_id: prod.id, new_product_name: prod.name, sale_price: sell, cash_paid: cashDiff,
      });
      await logAudit({ entity: "product", entityId: row.id, action: "create", summary: `استبدال: ${prod.name} مقابل ${row.brand} ${row.model} + ${cashDiff} نقدي` });
      return row;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["deals"] }); qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["invoices"] }); toast.success("تم تسجيل الاستبدال"); reset(); },
    onError: (e: any) => toast.error(e.message),
  });

  const del = useMutation({
    mutationFn: (id: string) => deleteDeal(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["deals"] }); qc.invalidateQueries({ queryKey: ["products"] }); toast.success("تم الحذف ورجع الجهاز من المخزون"); },
  });

  const today = new Date().toDateString();
  const todayDeals = (deals as any[]).filter((d) => new Date(d.created_at).toDateString() === today);
  const todayOut = todayDeals.reduce((s, d) => s + Number(d.price || 0), 0);

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <ArrowLeftRight className="text-primary h-6 w-6" /> الشراء والاستبدال <Badge>{deals.length}</Badge>
        </h1>
        <div className="flex gap-2">
          <Button onClick={() => { reset(); setMode("buy"); }}><ShoppingBag className="h-4 w-4 ml-1" /> شراء جهاز</Button>
          <Button variant="outline" onClick={() => { reset(); setMode("trade_in"); }}><Repeat className="h-4 w-4 ml-1" /> استبدال</Button>
        </div>
      </div>

      <Card className="p-3 text-sm flex flex-wrap gap-4">
        <span>شراء واستبدال النهاردة: <b>{todayDeals.length}</b></span>
        <span>قيمة الأجهزة الداخلة: <b>{fmt(todayOut, store?.currency)}</b></span>
      </Card>

      {(deals as any[]).length === 0 ? (
        <Card className="p-10 text-center text-muted-foreground">
          <Smartphone className="h-10 w-10 mx-auto mb-2 opacity-40" />
          لا توجد عمليات شراء أو استبدال
        </Card>
      ) : (
        <div className="space-y-2">
          {(deals as any[]).map((d) => (
            <Card key={d.id} className="p-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className={KIND[d.kind]?.cls}>{KIND[d.kind]?.label || d.kind}</Badge>
                  <span className="font-medium">{d.party_name}</span>
                  {d.party_phone ? <span className="text-xs text-muted-foreground" dir="ltr">{d.party_phone}</span> : null}
                </div>
                <div className="text-sm mt-1">{[d.brand, d.model].filter(Boolean).join(" ")}{d.storage_ram ? ` - ${d.storage_ram}` : ""}{d.serial_code ? ` - ${d.serial_code}` : ""}</div>
                {d.kind === "trade_in" ? (
                  <div className="text-xs text-muted-foreground mt-0.5">
                    مقابل {d.new_product_name} بسعر {fmt(Number(d.sale_price) || 0, store?.currency)} — دفع نقدي {fmt(Number(d.cash_paid) || 0, store?.currency)}
                  </div>
                ) : null}
                <div className="text-xs mt-1 flex gap-3">
                  <span>القيمة: <b>{fmt(Number(d.price) || 0, store?.currency)}</b></span>
                  <span className="text-muted-foreground">{new Date(d.created_at).toLocaleDateString("ar-EG")}</span>
                </div>
              </div>
              <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive shrink-0" onClick={() => del.mutate(d.id)}><Trash2 className="h-4 w-4" /></Button>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={mode !== null} onOpenChange={(o) => { if (!o) reset(); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{mode === "buy" ? "شراء جهاز من عميل" : "استبدال جهاز"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>{mode === "buy" ? "اسم البائع *" : "اسم العميل *"}</Label><Input value={party.name} onChange={(e) => setParty({ ...party, name: e.target.value })} /></div>
            <div><Label>الهاتف</Label><Input value={party.phone} onChange={(e) => setParty({ ...party, phone: e.target.value })} dir="ltr" inputMode="tel" /></div>

            <div className="col-span-2 text-sm font-semibold text-muted-foreground mt-1">{mode === "buy" ? "الجهاز الداخل" : "الجهاز القديم (الداخل)"}</div>
            <div><Label>الماركة</Label><Input value={oldDev.brand} onChange={(e) => f("brand", e.target.value)} placeholder="سامسونج" /></div>
            <div><Label>الموديل</Label><Input value={oldDev.model} onChange={(e) => f("model", e.target.value)} placeholder="A30" /></div>
            <div><Label>الذاكرة / الرام</Label><Input value={oldDev.storage_ram} onChange={(e) => f("storage_ram", e.target.value)} placeholder="64 جيجا / 3 رام" /></div>
            <div><Label>اللون</Label><Input value={oldDev.color} onChange={(e) => f("color", e.target.value)} /></div>
            <div>
              <Label>الحالة</Label>
              <Select value={oldDev.condition} onValueChange={(v) => f("condition", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="used">مستعمل</SelectItem>
                  <SelectItem value="new">جديد</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div><Label>السيريال / الكود</Label><Input value={oldDev.serial_code} onChange={(e) => f("serial_code", e.target.value)} dir="ltr" /></div>
            <div><Label>{mode === "buy" ? "السعر المدفوع *" : "قيمة الاستبدال *"}</Label><Input type="number" inputMode="decimal" value={oldDev.price} onChange={(e) => f("price", e.target.value)} /></div>

            {mode === "trade_in" && (
              <>
                <div className="col-span-2 text-sm font-semibold text-muted-foreground mt-1">الجهاز الجديد (الخارج)</div>
                <div className="col-span-2">
                  <Label>اختر الجهاز *</Label>
                  <Select value={newId} onValueChange={(v) => { setNewId(v); const p: any = (products as any[]).find((x) => x.id === v); setSalePrice(String(Number(p?.sell_price) || 0)); }}>
                    <SelectTrigger><SelectValue placeholder="اختر من المخزون" /></SelectTrigger>
                    <SelectContent>
                      {sellable.map((p: any) => (
                        <SelectItem key={p.id} value={p.id}>{p.name} — {fmt(Number(p.sell_price) || 0, store?.currency)} (متاح {p.stock})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div><Label>سعر البيع *</Label><Input type="number" inputMode="decimal" value={salePrice} onChange={(e) => setSalePrice(e.target.value)} /></div>
                <div className="flex items-end">
                  <div className="w-full rounded-md bg-muted px-3 py-2 text-sm">
                    العميل يدفع نقدًا: <b>{fmt(cashDiff, store?.currency)}</b>
                  </div>
                </div>
              </>
            )}

            <div className="col-span-2"><Label>ملاحظات</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={reset}>إلغاء</Button>
            <Button onClick={() => (mode === "buy" ? saveBuy : saveTrade).mutate()} disabled={saveBuy.isPending || saveTrade.isPending}>حفظ</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
