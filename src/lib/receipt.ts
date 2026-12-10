import { toLatin } from "@/lib/format";
import { code128Widths } from "@/lib/code128";

// Draws the receipt on a canvas and returns a PNG data URL.
// Canvas drawing shapes Arabic correctly in the WebView, so the thermal printer
// receives a real image instead of raw text bytes (thermal printers cannot shape Arabic).
type Row = { label: string; value: string; bold?: boolean; big?: boolean };

export function renderReceiptPng(
  inv: any,
  items: any[],
  store: any,
  currency: string,
  paper: "58" | "80" | "a4",
): string {
  if (paper === "a4") paper = "80";
  const W = paper === "58" ? 384 : 576;
  const M = paper === "58" ? 14 : 18;
  const base = paper === "58" ? 22 : 26;
  const font = (size: number, bold = false) => `${bold ? "bold " : ""}${size}px sans-serif`;
  const money = (n: any) => `${toLatin(Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 }))} ${currency}`;
  const totalQty = items.reduce((s: number, it: any) => s + Number(it.quantity || 0), 0);
  const remaining = Math.max(0, Number(inv.total || 0) - Number(inv.paid || 0));

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const draw = () => {
    let y = M;
    const line = (gap = 10) => {
      y += gap;
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(M, y);
      ctx.lineTo(W - M, y);
      ctx.stroke();
      ctx.setLineDash([]);
      y += gap + 6;
    };
    const text = (t: string, size: number, align: "right" | "left" | "center", bold = false, x?: number) => {
      ctx.font = font(size, bold);
      ctx.fillStyle = "#000";
      ctx.textAlign = align;
      ctx.textBaseline = "top";
      ctx.direction = "rtl";
      const px = x ?? (align === "center" ? W / 2 : align === "right" ? W - M : M);
      ctx.fillText(t, px, y);
      y += size + 8;
    };
    const row = (r: Row) => {
      const size = r.big ? base + 8 : base;
      ctx.font = font(size, r.bold);
      ctx.fillStyle = "#000";
      ctx.textBaseline = "top";
      const h = size + 8;
      ctx.direction = "rtl"; ctx.textAlign = "right";
      ctx.fillText(r.label, W - M, y);
      ctx.direction = "ltr"; ctx.textAlign = "left";
      ctx.fillText(r.value, M, y);
      y += h;
    };
    const wrap = (t: string, size: number, bold = false) => {
      ctx.font = font(size, bold);
      ctx.direction = "rtl";
      const words = String(t).split(" ");
      let lineText = "";
      const lines: string[] = [];
      for (const w of words) {
        const test = lineText ? lineText + " " + w : w;
        if (ctx.measureText(test).width > W - 2 * M) { lines.push(lineText); lineText = w; }
        else lineText = test;
      }
      if (lineText) lines.push(lineText);
      for (const l of lines) { ctx.textAlign = "right"; ctx.fillStyle = "#000"; ctx.textBaseline = "top"; ctx.fillText(l, W - M, y); y += size + 6; }
    };

    // header: logo circle with initials, shop name, address, phone
    const sname = String(store?.store_name || "المحل");
    const initials = (sname.match(/[A-Za-z0-9\u0621-\u064A]/g) || ["H"]).slice(0, 2).join("").toUpperCase();
    {
      const r = paper === "58" ? 26 : 30, cx = W / 2;
      y += 4;
      ctx.beginPath(); ctx.arc(cx, y + r, r, 0, Math.PI * 2); ctx.lineWidth = 3; ctx.strokeStyle = "#000"; ctx.stroke();
      ctx.font = font(r - 2, true); ctx.fillStyle = "#000"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.direction = "ltr";
      ctx.fillText(initials, cx, y + r + 1);
      y += r * 2 + 10;
    }
    {
      const latin = !/[\u0600-\u06FF]/.test(sname);
      ctx.direction = latin ? "ltr" : "rtl";
      ctx.font = font(base + 10, true); ctx.fillStyle = "#000"; ctx.textAlign = "center"; ctx.textBaseline = "top";
      ctx.fillText(sname, W / 2, y); y += base + 18;
    }
    if (store?.address) text(store.address, base - 6, "center");
    if (store?.phone) { ctx.direction = "ltr"; ctx.font = font(base - 6); ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillText(String(store.phone), W / 2, y); y += base + 2; }
    line(8);
    row({ label: "فاتورة رقم", value: `#${inv.invoice_number}`, bold: true });
    row({ label: "التاريخ", value: toLatin(new Date(inv.created_at).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })) });
    row({ label: "العميل", value: inv.customer_name || "عميل نقدي" });
    const cashier = inv.cashier_name || inv.employee_name || inv.created_by_name || "";
    if (cashier) row({ label: "الكاشير", value: String(cashier) });
    line(8);
    {
      ctx.font = font(base - 6, true); ctx.fillStyle = "#000"; ctx.textBaseline = "top";
      ctx.direction = "rtl"; ctx.textAlign = "right"; ctx.fillText("الصنف", W - M, y);
      ctx.textAlign = "left"; ctx.fillText("الإجمالي", M, y);
      y += base + 2;
      ctx.fillStyle = "#000"; ctx.fillRect(M, y, W - 2 * M, 1); y += 8;
    }
    for (const it of items) {
      wrap(String(it.product_name), base, true);
      if (it.unit_label) { ctx.font = font(base - 6); ctx.direction = "rtl"; ctx.textAlign = "right"; ctx.textBaseline = "top"; ctx.fillStyle = "#000"; ctx.fillText(String(it.unit_label), W - M, y); y += base - 2; }
      row({ label: `${toLatin(String(it.quantity))}${it.unit ? " " + it.unit : ""} × ${money(it.unit_price)}`, value: money(it.total) });
      y += 4;
    }
    line(8);
    row({ label: "عدد البنود", value: toLatin(String(items.length)) });
    const sub = items.reduce((s2: number, it: any) => s2 + Number(it.total || 0), 0);
    if (Number(inv.discount) > 0 || Number(inv.tax) > 0) row({ label: "المجموع", value: money(sub) });
    if (Number(inv.discount) > 0) row({ label: "الخصم", value: `- ${money(inv.discount)}` });
    if (Number(inv.tax) > 0) row({ label: "الضريبة", value: money(inv.tax) });
    ctx.fillStyle = "#000"; ctx.fillRect(M, y, W - 2 * M, 1); y += 8;
    row({ label: "الإجمالي", value: money(inv.total), bold: true, big: true });
    row({ label: "المدفوع", value: money(inv.paid) });
    if (remaining > 0) row({ label: "المتبقي", value: money(remaining), bold: true });
    line(8);
    {
      // Code 128 barcode of the invoice number
      const ref = "INV-" + String(inv.invoice_number ?? "");
      const widths = code128Widths(ref);
      const total = widths.reduce((a2: number, b2: number) => a2 + b2, 0);
      const mod = Math.max(1, Math.floor((W - 2 * M - 20) / total));
      let x = Math.round((W - total * mod) / 2);
      const bh = paper === "58" ? 48 : 60;
      ctx.fillStyle = "#000";
      widths.forEach((w2: number, i: number) => { if (i % 2 === 0) ctx.fillRect(x, y, w2 * mod, bh); x += w2 * mod; });
      y += bh + 4;
      ctx.direction = "ltr"; ctx.font = font(base - 8); ctx.textAlign = "center"; ctx.textBaseline = "top";
      ctx.fillText(ref, W / 2, y); y += base;
    }
    y += 6;
    const foot = String(store?.footer_note || "");
    if (foot) text(foot, base - 2, "center", true);
    if (!foot.replace(/[\u064B-\u0652]/g, "").includes("شكرا")) text("شكراً لزيارتكم", base - 2, "center", true);
    if (store?.return_policy) text(String(store.return_policy), base - 8, "center");
    y += 14;
    ctx.direction = "ltr"; ctx.font = font(base - 6); ctx.textAlign = "center"; ctx.fillText("- - - - - - - - - - - -", W / 2, y); y += base + 6;
    y += M;
    return y;
  };

  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, 10);
  const h = draw();
  canvas.width = W;
  canvas.height = Math.max(80, Math.ceil(h));
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  draw();
  return canvas.toDataURL("image/png");
}

/** Prints the receipt: through the phone's own print service (default) or the paired Bluetooth printer.
 *  paper "a4" prints the same receipt on an A4 page. Returns false when no route can print. */
export async function printReceiptNative(inv: any, items: any[], store: any, currency: string, paper: "58" | "80" | "a4"): Promise<boolean> {
  const { HPNative, isNative, getPrintRoute } = await import("@/lib/native");
  if (!isNative()) return false;
  const dataUrl = renderReceiptPng(inv, items, store, currency, paper);
  const png = dataUrl.split(",")[1];
  if (getPrintRoute() === "system") {
    await HPNative.systemPrint({ png, paper, job: "Invoice " + (inv?.invoice_number ?? "") });
    return true;
  }
  const p = await HPNative.getPrinter().catch(() => ({ address: "", name: "" }));
  if (!p?.address) return false;
  await HPNative.printImage({ png, paper });
  return true;
}
