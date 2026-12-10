import { code128Svg } from "@/lib/code128";
import { toLatin } from "@/lib/format";

const esc = (s: any) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

/** Full A4 invoice page (same look as the long receipt): logo circle, header, items, totals, barcode, thank-you. */
export function buildA4Html(inv: any, items: any[], store: any, currency: string): string {
  const money = (n: any) => `${toLatin(Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 }))} ${esc(currency)}`;
  const name = String(store?.store_name || "المحل");
  const initials = (name.match(/[A-Za-z0-9\u0621-\u064A]/g) || ["H"]).slice(0, 2).join("").toUpperCase();
  const qty = items.reduce((s, it) => s + Number(it.quantity || 0), 0);
  const sub = items.reduce((s, it) => s + Number(it.total || 0), 0);
  const remaining = Math.max(0, Number(inv.total || 0) - Number(inv.paid || 0));
  const date = toLatin(new Date(inv.created_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }));
  const ref = "INV-" + String(inv.invoice_number ?? "");
  const rows = items.map((it, i) => `<tr><td class="c">${i + 1}</td><td><b>${esc(it.product_name)}</b>${it.unit_label ? `<div class="s">${esc(it.unit_label)}</div>` : ""}</td><td class="c">${toLatin(String(it.quantity))}${it.unit ? " " + esc(it.unit) : ""}</td><td class="n">${money(it.unit_price)}</td><td class="n"><b>${money(it.total)}</b></td></tr>`).join("");
  const foot = String(store?.footer_note || "");
  return `<html dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
@page{margin:14mm}*{box-sizing:border-box}body{margin:0;font-family:sans-serif;color:#000;font-size:14px}
.hd{text-align:center}.logo{width:70px;height:70px;border:4px solid #000;border-radius:50%;margin:0 auto 8px;font-size:28px;font-weight:700;line-height:62px;direction:ltr}
.nm{font-size:30px;font-weight:700}.sm{font-size:13px;color:#222;margin-top:2px}
.dash{border-top:2px dashed #000;margin:14px 0}
.meta{display:flex;justify-content:space-between;gap:12px}.meta div{flex:1}.meta .k{color:#444;font-size:12px}.meta .v{font-weight:700;font-size:15px}
table{width:100%;border-collapse:collapse}th{border-bottom:2px solid #000;padding:8px 6px;text-align:right;font-size:13px}
td{padding:9px 6px;border-bottom:1px solid #bbb;vertical-align:top}.s{font-size:12px;color:#444}.c{text-align:center}.n{text-align:left;white-space:nowrap;direction:ltr}
.tot{width:46%;margin-right:auto;margin-top:14px}.tot div{display:flex;justify-content:space-between;padding:4px 0}
.big{font-size:22px;font-weight:700;border-top:2px solid #000;margin-top:6px;padding-top:8px!important}
.bc{text-align:center;margin-top:26px}.bc svg{height:60px;width:260px}.ty{text-align:center;font-weight:700;font-size:16px;margin-top:12px}
</style></head><body>
<div class="hd"><div class="logo">${esc(initials)}</div><div class="nm"><bdi dir="auto">${esc(name)}</bdi></div>${store?.address ? `<div class="sm">${esc(store.address)}</div>` : ""}${store?.phone ? `<div class="sm" dir="ltr">${esc(store.phone)}</div>` : ""}</div>
<div class="dash"></div>
<div class="meta"><div><div class="k">فاتورة رقم</div><div class="v">#${esc(inv.invoice_number)}</div></div><div><div class="k">التاريخ</div><div class="v">${esc(date)}</div></div><div><div class="k">العميل</div><div class="v">${esc(inv.customer_name || "عميل نقدي")}</div></div></div>
<div class="dash"></div>
<table><thead><tr><th class="c" style="width:36px">#</th><th>الصنف</th><th class="c">الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>
<div class="tot"><div><span>عدد البنود</span><span>${toLatin(String(items.length))}</span></div>
${Number(inv.discount) > 0 || Number(inv.tax) > 0 ? `<div><span>المجموع</span><span dir="ltr">${money(sub)}</span></div>` : ""}
${Number(inv.discount) > 0 ? `<div><span>الخصم</span><span dir="ltr">- ${money(inv.discount)}</span></div>` : ""}
${Number(inv.tax) > 0 ? `<div><span>الضريبة</span><span dir="ltr">${money(inv.tax)}</span></div>` : ""}
<div class="big"><span>الإجمالي</span><span dir="ltr">${money(inv.total)}</span></div>
<div><span>المدفوع</span><span dir="ltr">${money(inv.paid)}</span></div>
${remaining > 0 ? `<div><b>المتبقي</b><b dir="ltr">${money(remaining)}</b></div>` : ""}</div>
<div class="dash"></div>
<div class="bc">${code128Svg(ref, { height: 60, module: 2 })}<div class="sm" dir="ltr">${esc(ref)}</div></div>
${foot ? `<div class="ty">${esc(foot)}</div>` : ""}<div class="ty">شكراً لزيارتكم</div>
</body></html>`;
}
