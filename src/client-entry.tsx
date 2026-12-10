import "./polyfills";
import React from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { getRouter } from "./router";
import "./styles.css";
import { startSyncLoop } from "./lib/sync";

// Android app: window.print() does nothing in a WebView, route it to the native print dialog.
const nativePrint = (window as any).AndroidPrint;
if (nativePrint) window.print = () => nativePrint.print();

if ((import.meta as any).env?.VITE_PC && "serviceWorker" in navigator) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("./sw.js").catch(() => {}); });
}

startSyncLoop();

const router = getRouter();
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RouterProvider router={router} context={{ queryClient: (router as any).options.context.queryClient }} />
  </React.StrictMode>
);
