import { Capacitor, registerPlugin } from "@capacitor/core";

// Native bridge implemented in android/app/src/main/java/com/homepro/pos/NativePlugin.java
// - startScan: opens the native ZXing camera screen (no Google services needed)
// - listPrinters / setPrinter / printImage: Bluetooth ESC/POS printing (58mm / 80mm)
export interface HPNativePlugin {
  startScan(o: { continuous: boolean }): Promise<{ code?: string }>;
  listPrinters(): Promise<{ devices: { name: string; address: string }[]; selected: string; selectedName: string }>;
  setPrinter(o: { address: string; name: string }): Promise<void>;
  getPrinter(): Promise<{ address: string; name: string }>;
  printImage(o: { png: string; paper: string }): Promise<void>;
  printHtml(o: { html: string; job?: string }): Promise<void>;
  systemPrint(o: { png: string; paper: string; job?: string }): Promise<void>;
  printPage(o: { job?: string }): Promise<void>;
  printHtml(o: { html: string; job?: string }): Promise<void>;
  addListener(event: "code", cb: (d: { code: string }) => void): Promise<{ remove: () => void }>;
}

export const HPNative = registerPlugin<HPNativePlugin>("HPNative");

export const isNative = () => {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
};

export const getPaper = (): "58" | "80" => {
  try {
    const p = localStorage.getItem("receipt_paper") || "thermal80";
    return p === "thermal58" ? "58" : "80";
  } catch { return "80"; }
};

export async function getPrinter() {
  try { return await HPNative.getPrinter(); } catch { return { address: "", name: "" }; }
}

export type PrintRoute = "system" | "bluetooth";
export const getPrintRoute = (): PrintRoute => {
  try { return localStorage.getItem("print_route") === "bluetooth" ? "bluetooth" : "system"; } catch { return "system"; }
};
export const setPrintRoute = (r: PrintRoute) => { try { localStorage.setItem("print_route", r); } catch {} };
