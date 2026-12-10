import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScanLine } from "lucide-react";
import { toast } from "sonner";
import { HPNative, isNative } from "@/lib/native";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";

// Camera scanner using a bundled ZXing decoder (no Google services / BarcodeDetector needed).
// continuous = keep the camera open after each scan (sell screen).
export function BarcodeScanButton({ onDetected, continuous = false, label }: {
  onDetected: (code: string) => void; continuous?: boolean; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cbRef = useRef(onDetected);
  cbRef.current = onDetected;
  const [err, setErr] = useState("");
  const native = isNative();

  const nativeScan = async () => {
    try {
      if (continuous) {
        const h = await HPNative.addListener("code", (d) => cbRef.current(d.code));
        try { await HPNative.startScan({ continuous: true }); } finally { h.remove(); }
      } else {
        const r = await HPNative.startScan({ continuous: false });
        if (r?.code) cbRef.current(r.code);
      }
    } catch (e: any) {
      const m = String(e?.message || e || "");
      if (!/cancel/i.test(m)) toast.error("تعذر تشغيل الكاميرا: " + m);
    }
  };

  useEffect(() => {
    if (!open || native) return;
    setErr("");
    let stopped = false;
    let controls: { stop: () => void } | null = null;
    let last = "", lastAt = 0;
    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.QR_CODE, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF, BarcodeFormat.DATA_MATRIX,
    ]);
    hints.set(DecodeHintType.TRY_HARDER, true);
    const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120 });

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no-camera-api");
        controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } },
          videoRef.current!,
          (result) => {
            if (stopped || !result) return;
            const text = result.getText();
            const now = Date.now();
            if (text === last && now - lastAt < 1800) return; // same code held in front of camera
            last = text; lastAt = now;
            try { navigator.vibrate?.(40); } catch {}
            cbRef.current(text);
            if (!continuous) { stopped = true; controls?.stop(); setOpen(false); }
          },
        );
        if (stopped) controls?.stop();
      } catch (e: any) {
        const name = e?.name || e?.message || "";
        setErr(/NotAllowed|Permission/i.test(name)
          ? "الكاميرا مقفولة. افتح إعدادات الموبايل > التطبيقات > اسم التطبيق > الأذونات وفعّل الكاميرا."
          : "تعذر تشغيل الكاميرا على الجهاز ده.");
        toast.error("تعذر تشغيل الكاميرا");
      }
    })();

    return () => { stopped = true; try { controls?.stop(); } catch {} };
  }, [open, continuous]);

  return (
    <>
      <Button type="button" variant="outline" size={label ? "default" : "icon"} onClick={() => (native ? nativeScan() : setOpen(true))} title="مسح باركود / QR بالكاميرا" className="h-12 gap-1">
        <ScanLine className="h-5 w-5" />{label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>مسح الباركود / QR</DialogTitle></DialogHeader>
          {err ? (
            <div className="text-sm text-muted-foreground p-4 text-center">{err}</div>
          ) : (
            <div className="relative rounded-lg overflow-hidden bg-black aspect-square">
              <video ref={videoRef} className="w-full h-full object-cover" muted playsInline autoPlay />
              <div className="absolute inset-8 border-2 border-primary rounded-lg pointer-events-none" />
            </div>
          )}
          {continuous && !err && <div className="text-xs text-center text-muted-foreground">الكاميرا فاتحة: وجّه على الباركود تلو التاني، وقفلها لما تخلص.</div>}
        </DialogContent>
      </Dialog>
    </>
  );
}
