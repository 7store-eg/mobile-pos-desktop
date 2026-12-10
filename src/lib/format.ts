// Every number in the app is shown with Western (Latin) digits 0-9, even inside Arabic text.
const AR = /[\u0660-\u0669\u06F0-\u06F9]/g;
export const toLatin = (s: any): string =>
  String(s ?? "").replace(AR, (d) => String(d.charCodeAt(0) & 0x0f));

export const fmt = (n: number, currency = "ج.م") =>
  `${toLatin(Number(n || 0).toLocaleString("ar-EG-u-nu-latn", { maximumFractionDigits: 2 }))} ${currency}`;

export const dateFmt = (d: string | Date) =>
  toLatin(new Date(d).toLocaleString("ar-EG-u-nu-latn", { dateStyle: "short", timeStyle: "short" }));
