import { useState, useEffect } from "react";
// PC / browser build (VITE_PC=1): installable web app. Android builds keep this off.
export const PWA_DISABLED = !(import.meta as any).env?.VITE_PC;
let deferred: any = null;
export function usePwa() {
  const [online, setOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [canInstall, setCanInstall] = useState(!!deferred);
  const [installed, setInstalled] = useState(PWA_DISABLED || (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(display-mode: standalone)").matches));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    const bip = (e: any) => { e.preventDefault(); deferred = e; setCanInstall(true); };
    const done = () => { deferred = null; setCanInstall(false); setInstalled(true); };
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    if (!PWA_DISABLED) { window.addEventListener("beforeinstallprompt", bip); window.addEventListener("appinstalled", done); }
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); window.removeEventListener("beforeinstallprompt", bip); window.removeEventListener("appinstalled", done); };
  }, []);
  const install = async () => {
    if (!deferred) return false;
    deferred.prompt();
    const r = await deferred.userChoice;
    deferred = null; setCanInstall(false);
    return r?.outcome === "accepted";
  };
  return { online, canInstall: PWA_DISABLED ? false : canInstall, install, installed };
}
