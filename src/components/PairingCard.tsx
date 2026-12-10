import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Link2, Loader2, RefreshCw, Smartphone, Monitor, Unlink } from "lucide-react";
import QRCode from "qrcode";
import { getDevice, startPairing, joinWithCode, syncOnce, unpair, pendingCount, type Device } from "@/lib/sync";
import { isNative } from "@/lib/native";
import { BarcodeScanButton } from "@/components/BarcodeScanButton";

const PREFIXES = ["A", "B", "C", "D", "E", "F"];

export function PairingCard({ storeName, kind }: { storeName: string; kind: string }) {
  const [dev, setDev] = useState<Device | null>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [pending, setPending] = useState(0);
  const [msg, setMsg] = useState("");
  const phone = isNative();

  const refresh = async () => {
    const d = await getDevice();
    setDev(d);
    setPending(await pendingCount().catch(() => 0));
  };
  useEffect(() => { refresh(); const t = setInterval(refresh, 3000); return () => clearInterval(t); }, []);

  const createShop = async () => {
    setBusy(true); setMsg("");
    try {
      const prefix = localStorage.getItem("pos.device.prefix") || "A";
      const r = await startPairing(storeName || "محل", kind, prefix);
      localStorage.setItem("pos.device.prefix", prefix);
      setPairCode(r.code);
      const url = await QRCode.toDataURL(r.code, { margin: 1, width: 260 });
      setQr(url);
      await refresh();
      toast.success("اتعمل كود الربط");
    } catch (e: any) {
      toast.error(e?.message || "فشل إنشاء الكود");
    } finally { setBusy(false); }
  };

  const join = async (c?: string) => {
    const value = (c ?? joinCode).trim().toUpperCase();
    if (value.length < 4) { toast.error("اكتب الكود اللي على الكمبيوتر"); return; }
    setBusy(true); setMsg("");
    try {
      const prefix = localStorage.getItem("pos.device.prefix") || "B";
      const d = await joinWithCode(value, phone ? "موبايل" : "جهاز", prefix);
      localStorage.setItem("pos.device.prefix", d.prefix);
      await syncOnce(true);
      await refresh();
      toast.success("تم الربط");
    } catch (e: any) {
      const m = String(e?.message || "");
      toast.error(/invalid or expired/i.test(m) ? "الكود غلط أو انتهت صلاحيته. اعمل كود جديد من الكمبيوتر." : (m || "فشل الربط"));
    } finally { setBusy(false); }
  };

  const runNow = async () => {
    setBusy(true);
    const r = await syncOnce(true);
    setBusy(false);
    setMsg(r.ok ? "تمت المزامنة" : (r as any).reason === "offline" ? "مفيش إنترنت" : ((r as any).message || "فشلت المزامنة"));
    refresh();
  };

  return (
    <Card className="p-6 space-y-3">
      <h2 className="font-semibold flex items-center gap-2"><Link2 className="h-4 w-4" /> ربط الكمبيوتر بالموبايل</h2>

      {!dev ? (
        <>
          <p className="text-xs text-muted-foreground">
            البيانات بتتخزن على الجهاز نفسه وبتتزامن مع الجهاز التاني في الخلفية. الشاشات والبيع ما بيستنوش الإنترنت أبداً.
          </p>
          {phone ? (
            <div className="space-y-2">
              <Label>الكود الظاهر على الكمبيوتر</Label>
              <div className="flex gap-2">
                <Input value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} placeholder="مثال: DKG3TW" className="text-center text-lg tracking-widest" />
                <BarcodeScanButton onDetected={(v) => { setJoinCode(v.toUpperCase()); join(v); }} />
              </div>
              <Button onClick={() => join()} disabled={busy} className="w-full">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Smartphone className="h-4 w-4 ml-1" />} ربط بالموبايل
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Button onClick={createShop} disabled={busy} className="w-full">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Monitor className="h-4 w-4 ml-1" />} اعمل كود ربط للكمبيوتر
              </Button>
              {qr && (
                <div className="text-center space-y-1">
                  <img src={qr} alt="QR" className="mx-auto rounded-lg border" width={220} height={220} />
                  <div className="text-2xl font-bold tracking-[0.3em]">{pairCode}</div>
                  <p className="text-xs text-muted-foreground">افتح الإعدادات على الموبايل واضغط زر المسح، أو اكتب الكود. صالح 15 دقيقة.</p>
                </div>
              )}
              <div className="border-t pt-3 space-y-2">
                <Label className="text-xs">أو اربط الكمبيوتر ده بجهاز موجود بالفعل</Label>
                <div className="flex gap-2">
                  <Input value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} placeholder="الكود من الجهاز التاني" className="text-center" />
                  <Button variant="outline" onClick={() => join()} disabled={busy}>ربط</Button>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">الحالة</span>
            <Badge variant={pending ? "secondary" : "outline"}>{pending ? `فيه ${pending} تغيير مستني` : "متزامن"}</Badge>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">كود الفواتير</span>
            <Badge>{dev.prefix}</Badge>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={runNow} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4 ml-1" />} مزامنة الآن
            </Button>
            <Button variant="ghost" className="text-destructive" onClick={async () => { if (confirm("فك الربط؟ البيانات تفضل على الجهاز.")) { await unpair(); refresh(); } }}>
              <Unlink className="h-4 w-4" />
            </Button>
          </div>
          {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
        </div>
      )}
    </Card>
  );
}
