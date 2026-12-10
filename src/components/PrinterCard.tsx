import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import { HPNative, isNative, getPrintRoute, setPrintRoute, type PrintRoute } from "@/lib/native";
import { renderReceiptPng } from "@/lib/receipt";

export function PrinterCard() {
  const native = isNative();
  const [devices, setDevices] = useState<{ name: string; address: string }[]>([]);
  const [sel, setSel] = useState("");
  const [busy, setBusy] = useState(false);
  const [route, setRoute] = useState<PrintRoute>(getPrintRoute());
  const [paper, setPaperState] = useState<string>(() => {
    try { return localStorage.getItem("receipt_paper") || "thermal80"; } catch { return "thermal80"; }
  });
  const setPaper = (v: string) => { setPaperState(v); try { localStorage.setItem("receipt_paper", v); } catch {} };

  const load = async () => {
    setBusy(true);
    try {
      const r = await HPNative.listPrinters();
      setDevices(r.devices || []);
      setSel(r.selected || "");
      if (!r.devices?.length) toast.error("مفيش طابعات مقترنة. اقرن الطابعة من بلوتوث الموبايل الأول.");
    } catch (e: any) {
      toast.error("تعذر قراءة الطابعات: " + (e?.message || e));
    } finally { setBusy(false); }
  };
  useEffect(() => { if (native && getPrintRoute() === "bluetooth") load(); }, []);

  const pick = async (addr: string) => {
    const d = devices.find((x) => x.address === addr);
    if (!d) return;
    await HPNative.setPrinter({ address: d.address, name: d.name });
    setSel(addr);
    toast.success("تم اختيار الطابعة: " + d.name);
  };

  const test = async () => {
    try {
      const p = paper === "thermal58" ? "58" : paper === "a4" ? "a4" : "80";
      const png = renderReceiptPng(
        { invoice_number: "TEST", created_at: new Date().toISOString(), customer_name: "تجربة طباعة", total: 1234.5, paid: 1234.5, discount: 0, tax: 0 },
        [{ product_name: "منتج تجريبي", quantity: 2, unit_price: 617.25, total: 1234.5 }],
        { store_name: "تجربة الطابعة", footer_note: "0123456789" }, "ج.م", p,
      );
      if (route === "system" || p === "a4") await HPNative.systemPrint({ png: png.split(",")[1], paper: p, job: "Test" });
      else await HPNative.printImage({ png: png.split(",")[1], paper: p });
      toast.success("اتبعتت صفحة التجربة");
    } catch (e: any) {
      toast.error("فشلت الطباعة: " + (e?.message || e));
    }
  };

  return (
    <Card className="p-4 sm:p-6 space-y-3">
      <div className="font-bold flex items-center gap-2"><Printer className="h-5 w-5" /> الطابعة الحرارية (بلوتوث)</div>
      <div className="space-y-1">
        <Label>مقاس الورق</Label>
        <Select value={paper} onValueChange={setPaper}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="thermal80">حراري 80mm</SelectItem>
            <SelectItem value="thermal58">حراري 58mm</SelectItem>
            <SelectItem value="a4">ورق A4 (طباعة عادية)</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {native ? (
        <>
          <div className="space-y-1">
            <Label>طريقة الطباعة</Label>
            <Select value={route} onValueChange={(v) => { setRoute(v as PrintRoute); setPrintRoute(v as PrintRoute); }}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="system">خدمة الطباعة بتاعة الموبايل (أي طابعة متظبطة على الموبايل)</SelectItem>
                <SelectItem value="bluetooth">بلوتوث مباشر (طابعة حرارية)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {route === "system" && <p className="text-xs text-muted-foreground">لما تدوس طباعة هتظهر شاشة الطباعة بتاعة أندرويد، اختار الطابعة منها.</p>}
          <div className="space-y-1">
            <Label>طابعة البلوتوث</Label>
            <Select value={sel} onValueChange={pick}>
              <SelectTrigger><SelectValue placeholder="اختار طابعة مقترنة" /></SelectTrigger>
              <SelectContent>
                {devices.map((d) => <SelectItem key={d.address} value={d.address}>{d.name} ({d.address})</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" onClick={load} disabled={busy}>تحديث القائمة</Button>
            <Button onClick={test} disabled={route === "bluetooth" && !sel}>طباعة تجربة</Button>
          </div>
          <p className="text-xs text-muted-foreground">اقرن الطابعة من إعدادات بلوتوث الموبايل الأول، وبعدين اخترها هنا.</p>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">الطباعة بالبلوتوث شغالة في تطبيق الأندرويد بس.</p>
      )}
    </Card>
  );
}
