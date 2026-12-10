import { useEffect, useState, useCallback } from "react";
import { KeyRound, Copy, Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { activate, checkLicense, remoteCheck, type LicState } from "@/lib/license";

export function useLicense() {
  const [state, setState] = useState<LicState | null>(null);
  const refresh = useCallback(async () => setState(await checkLicense()), []);
  useEffect(() => {
    let alive = true;
    (async () => {
      const s = await checkLicense();
      if (alive) setState(s);
      const changed = await remoteCheck();
      if (changed && alive) setState(await checkLicense());
    })();
    const t = setInterval(async () => {
      await remoteCheck();
      if (alive) setState(await checkLicense());
    }, 10 * 60 * 1000);
    // local expiry is re-evaluated often so short trials end on time; the server is asked on resume (at most once a minute)
    let n = 0;
    const tick = setInterval(() => {
      n++;
      // locked screens ask the server every ~30 s, so "marked paid" unlocks the phone without a new code
      if (n % 2 === 0 && document.visibilityState === "visible") remoteCheck().then(async c => { if (c && alive) setState(await checkLicense()); });
      checkLicense().then(s => alive && setState(prev => (prev && prev.status === s.status && prev.device === s.device && (prev as any).lifetime === (s as any).lifetime ? prev : s)));
    }, 15 * 1000);
    let lastRemote = 0;
    const onVis = async () => {
      if (document.visibilityState !== "visible") return;
      if (alive) setState(await checkLicense());
      if (Date.now() - lastRemote > 60 * 1000) {
        lastRemote = Date.now();
        const changed = await remoteCheck();
        if (changed && alive) setState(await checkLicense());
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; clearInterval(t); clearInterval(tick); document.removeEventListener("visibilitychange", onVis); };
  }, []);
  return { state, refresh, setState };
}

export function ActivationScreen({ state, onDone }: { state: LicState; onDone: (s: LicState) => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);

  const title =
    state.status === "blocked" ? "تم إيقاف هذه النسخة"
    : state.status === "expired" ? "انتهت مدة التفعيل"
    : "تفعيل التطبيق";
  const sub =
    state.status === "blocked" ? "تواصل مع المطور لإعادة التشغيل."
    : state.status === "expired" ? "لو دي نهاية التجربة، التطبيق هيفتح لوحده بعد ما المطور يأكد الدفع. أو اطلب كود جديد."
    : "ابعت كود الجهاز للمطور واكتب كود التفعيل اللي هيرجعلك.";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg("");
    try {
      const r = await activate(code);
      if (r.status === "ok") onDone(r); else setMsg((r as any).message || "الكود غير صحيح");
    } finally { setBusy(false); }
  };
  const [chk, setChk] = useState(false);
  const refreshStatus = async () => {
    setChk(true);
    try { await remoteCheck(); const s = await checkLicense(); if (s.status === "ok") onDone(s); else setMsg("لسه مفيش تحديث من المطور. جرب بعد شوية."); } finally { setChk(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(state.device); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {}
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-gradient-primary p-4" dir="rtl">
      <Card className="w-full max-w-sm p-8 shadow-elevated">
        <div className="flex flex-col items-center gap-3 mb-5">
          <div className="bg-gradient-primary text-primary-foreground rounded-2xl p-4">
            {state.status === "blocked" ? <ShieldAlert className="h-8 w-8" /> : <KeyRound className="h-8 w-8" />}
          </div>
          <h1 className="text-2xl font-bold" data-testid="lic-title">{title}</h1>
          <p className="text-sm text-muted-foreground text-center">{sub}</p>
        </div>
        <div className="mb-4 rounded-lg border bg-secondary/40 p-3 text-center">
          <div className="text-xs text-muted-foreground mb-1">كود الجهاز</div>
          <div className="font-mono text-xl font-bold tracking-wider" dir="ltr" data-testid="device-id">{state.device}</div>
          <button type="button" onClick={copy} className="mt-1 inline-flex items-center gap-1 text-xs text-primary">
            <Copy className="h-3 w-3" /> {copied ? "تم النسخ" : "نسخ"}
          </button>
        </div>
        {(state.status === "expired" || state.status === "blocked") && (
          <Button type="button" variant="outline" onClick={refreshStatus} disabled={chk} className="w-full h-11 mb-3">
            {chk && <Loader2 className="h-4 w-4 animate-spin ml-2" />} تحديث الحالة (بعد الدفع)
          </Button>
        )}
        {state.status !== "blocked" && (
          <form onSubmit={submit} className="space-y-3">
            <Input
              value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="الصق كود التفعيل هنا" dir="ltr" autoComplete="off" autoCapitalize="characters"
              className={"text-center font-mono " + (code.length > 20 ? "text-xs tracking-normal" : "text-lg tracking-widest")} required
            />
            {msg && <div className="text-sm text-destructive text-center">{msg}</div>}
            <Button type="submit" disabled={busy || code.trim().length < 8} className="w-full bg-gradient-primary text-primary-foreground h-11">
              {busy && <Loader2 className="h-4 w-4 animate-spin ml-2" />} تفعيل
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
