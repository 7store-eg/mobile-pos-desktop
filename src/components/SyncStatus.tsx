import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Check, Loader2, AlertTriangle, CloudOff, RefreshCw } from "lucide-react";
import { syncState, onSyncChange, getDevice, syncOnce } from "@/lib/sync";

function clock(iso?: string | null) {
  if (!iso) return "";
  try { return new Date(iso).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }); } catch { return ""; }
}

/** Always-visible, honest connection state. Green only after a sync really succeeded. */
export function SyncStatus() {
  const [st, setSt] = useState<any>(() => syncState());
  const [dev, setDev] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const upd = () => setSt(syncState());
    const off = onSyncChange(upd);
    getDevice().then(setDev);
    const t = setInterval(() => { upd(); getDevice().then(setDev); }, 3000);
    return () => { off(); clearInterval(t); };
  }, []);

  const run = async () => { setBusy(true); try { await syncOnce(true); } finally { setBusy(false); setSt(syncState()); } };

  if (!dev) {
    return <Badge variant="outline" className="text-[10px] gap-1 whitespace-nowrap"><CloudOff className="h-3 w-3" />مش مربوط</Badge>;
  }
  if (st.lastError) {
    const revoked = /unauthorized|401|jwt|token/i.test(String(st.lastError));
    return (
      <button type="button" onClick={run} title={String(st.lastError)} className="shrink-0">
        <Badge variant="destructive" className="text-[10px] gap-1 whitespace-nowrap">
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <AlertTriangle className="h-3 w-3" />}
          {revoked ? "اتفصل" : "المزامنة واقفة"}
        </Badge>
      </button>
    );
  }
  if (st.syncing || busy) {
    return <Badge variant="secondary" className="text-[10px] gap-1 whitespace-nowrap"><Loader2 className="h-3 w-3 animate-spin" />بيزامن</Badge>;
  }
  if (!st.lastOk) {
    return (
      <button type="button" onClick={run} className="shrink-0">
        <Badge variant="outline" className="text-[10px] gap-1 whitespace-nowrap"><RefreshCw className="h-3 w-3" />لسه ما زامنش</Badge>
      </button>
    );
  }
  return (
    <button type="button" onClick={run} title="اضغط للمزامنة الآن" className="shrink-0">
      <Badge variant="outline" className="text-[10px] gap-1 whitespace-nowrap border-emerald-500/40 text-emerald-600">
        <Check className="h-3 w-3" />آخر مزامنة {clock(st.lastOk)}
      </Badge>
    </button>
  );
}
