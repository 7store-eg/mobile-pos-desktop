import { useEffect, useState, useCallback } from "react";
import { getCachedSettings, cacheSettings, isOnline } from "@/lib/offlineDb";
import { setCurrentEmployee } from "@/lib/permissions";

const KEY = "pos.unlocked";
const EVT = "pos-lock-change";
const notify = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(EVT)); };

export function isUnlocked() {
  return typeof window !== "undefined" && localStorage.getItem(KEY) === "1";
}

export function lockApp() {
  if (typeof window !== "undefined") localStorage.removeItem(KEY);
  setCurrentEmployee(null);
  notify();
}

export function useAppLock() {
  const [unlocked, setUnlocked] = useState<boolean>(false);
  const [ready, setReady] = useState(false);

  // Every component using this hook must see the same state (the login page and AuthGate are separate instances).
  useEffect(() => {
    const sync = () => setUnlocked(isUnlocked());
    window.addEventListener(EVT, sync);
    return () => window.removeEventListener(EVT, sync);
  }, []);

  useEffect(() => {
    setUnlocked(isUnlocked());
    setReady(true);
  }, []);

  const tryUnlock = useCallback(async (pw: string) => {
    // Never hang: IndexedDB read gets a 2.5s limit, then fall back to the cached password copy.
    let settings: any = null;
    try {
      settings = await Promise.race([
        getCachedSettings(),
        new Promise<null>((r) => setTimeout(() => r(null), 2500)),
      ]);
    } catch { settings = null; }
    const real = settings?.app_password || localStorage.getItem("pos.cachedPw") || "123456";
    if (pw === real) {
      localStorage.setItem(KEY, "1");
      setUnlocked(true);
      notify();
      return true;
    }
    return false;
  }, []);

  const lock = useCallback(() => {
    lockApp();
    setUnlocked(false);
  }, []);

  return { unlocked, ready, tryUnlock, lock };
}
