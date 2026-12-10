import { useEffect, useState } from "react";
import { getDevice, onSyncChange, pendingCount, syncOnce, syncState } from "@/lib/sync";

export function useOfflineSync() {
  const [pending, setPending] = useState(0);
  const [st, setSt] = useState(syncState());
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const n = await pendingCount().catch(() => 0);
      if (alive) { setPending(n); setSt(syncState()); }
    };
    refresh();
    const off = onSyncChange(refresh);
    const t = setInterval(refresh, 4000);
    return () => { alive = false; off(); clearInterval(t); };
  }, []);
  return { pending, syncing: st.syncing, paired: st.paired, lastError: st.lastError, runSync: async (_silent?: boolean) => { await syncOnce(true); } };
}
