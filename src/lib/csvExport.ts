import { saveFile } from "./saveFile";
// Lightweight CSV export/import — opens directly in Excel/Google Sheets.
// Avoids adding an .xlsx dependency that can't be verified in this environment.

function toCsvValue(v: any) {
  if (v === null || v === undefined) return "";
  const s = String(v).replace(/"/g, '""');
  return /[",\n\r]/.test(s) ? `"${s}"` : s;
}

export function downloadCsv(filename: string, rows: Record<string, any>[]) {
  const safeRows = rows.length ? rows : [{}];
  const headerSet = new Set<string>();
  safeRows.forEach((r) => Object.keys(r).forEach((k) => headerSet.add(k)));
  const headers = Array.from(headerSet);
  const lines = [
    headers.join(","),
    ...safeRows.map((r) => headers.map((h) => toCsvValue(r[h])).join(",")),
  ];
  // BOM so Arabic text opens correctly in Excel
  const csv = "\uFEFF" + lines.join("\r\n");
  saveFile(filename, csv, "text/csv;charset=utf-8;").catch(() => {});
}

// Parses a simple CSV (handles quoted fields with commas/newlines) into row objects.
export function parseCsv(text: string): Record<string, string>[] {
  const clean = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let field = "", row: string[] = [], inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i], next = clean[i + 1];
    if (inQuotes) {
      if (c === '"' && next === '"') { field += '"'; i++; }
      else if (c === '"') { inQuotes = false; }
      else field += c;
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (c === "\r") { /* skip */ }
      else field += c;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).filter((r) => r.some((v) => v.trim() !== "")).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => { obj[h] = (r[idx] ?? "").trim(); });
    return obj;
  });
}
