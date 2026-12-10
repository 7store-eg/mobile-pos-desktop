import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo, useRef, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { fileToJpeg, fileToThumb } from "@/lib/imageResize";
import { Camera, ImagePlus } from "lucide-react";
import { Plus, Pencil, Trash2, Search, Package, Tag, Settings2, X, Download, Upload, Shirt, Printer } from "lucide-react";
import { toast } from "sonner";
import { fmt } from "@/lib/format";
import { logAudit } from "@/lib/auditLog";
import { useStoreSettings } from "@/hooks/useStore";
import {
  deleteProductOffline, getProducts, saveProductOffline,
  getCategories, addCategory, renameCategory, deleteCategoryCascade,
  getUnits, addUnit, renameUnit, deleteUnitCascade, localId, sumVariantsStock, variantLabel, genBarcode,
} from "@/lib/offlineDb";
import { downloadCsv, parseCsv } from "@/lib/csvExport";
import { schemaFor, isDeviceCategory } from "@/lib/accessoryFields";
import { BarcodeScanButton } from "@/components/BarcodeScanButton";
import { code128Svg } from "@/lib/code128";

export const Route = createFileRoute("/products")({ component: ProductsPage });

const empty = {
  name: "", sku: "", category: "", unit: "", cost_price: 0, sell_price: 0, stock: 0, min_stock: 5, barcode: "", image: "", image_thumb: "",
  // محل هدوم: مقاسات وألوان (اختياري لكل منتج)
  has_variants: false, variants: [] as any[],
  // محل موبايلات
  brand: "", model: "", storage_ram: "", color: "", condition: "new",
  serial_code: "", warranty_months: 0,
  battery_health: "", network: "", region: "", has_box: false, has_charger: false, device_notes: "",
  // مستلزمات: خصائص حسب نوع المستلزم (شاحن، بطارية، جراب...)
  attrs: {} as Record<string, any>,
};

function ProductsPage() {
  const qc = useQueryClient();
  const { data: store } = useStoreSettings();
  const [search, setSearch] = useState("");
  const [filterCat, setFilterCat] = useState("الكل");
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState<any>(null);
  const [form, setForm] = useState<any>(empty);
  const [newCat, setNewCat] = useState("");
  const [addCatMode, setAddCatMode] = useState(false);
  const [manageCatOpen, setManageCatOpen] = useState(false);
  const [catEditing, setCatEditing] = useState<string | null>(null);
  const [catEditValue, setCatEditValue] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  // ===== طباعة ستيكرات الباركود =====
  const [labelProduct, setLabelProduct] = useState<any>(null);
  const [labelCopies, setLabelCopies] = useState<Record<string, string>>({});
  const [labelSize, setLabelSize] = useState("50x30");
  const labelRows = (p: any) =>
    p?.has_variants
      ? (p.variants || []).map((v: any) => ({ key: v.id, title: variantLabel(v), barcode: v.barcode, price: Number(v.price) > 0 ? Number(v.price) : Number(p.sell_price), stock: Number(v.stock) }))
      : p ? [{ key: p.id, title: "", barcode: p.barcode, price: Number(p.sell_price), stock: Number(p.stock) }] : [];
  const openLabels = (p: any) => {
    const init: Record<string, string> = {};
    labelRows(p).forEach((r: any) => { init[r.key] = String(Math.max(1, r.stock)); });
    setLabelCopies(init); setLabelProduct(p);
  };
  const esc = (t: any) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as any)[c]);
  const printLabels = () => {
    const p = labelProduct; if (!p) return;
    const [w, h] = labelSize.split("x").map(Number);
    const labels: string[] = [];
    for (const r of labelRows(p)) {
      const n = Math.max(0, Math.floor(Number(labelCopies[r.key]) || 0));
      if (!r.barcode || n === 0) continue;
      const html = `<div class="l"><div class="s">${esc(store?.store_name || "")}</div><div class="n">${esc(p.name)}</div>${r.title ? `<div class="v">${esc(r.title)}</div>` : ""}<div class="b">${code128Svg(String(r.barcode), { height: 40, module: 1.6 })}</div><div class="c">${esc(r.barcode)}</div><div class="p">${esc(fmt(r.price, currency))}</div></div>`;
      for (let i = 0; i < n; i++) labels.push(html);
    }
    if (labels.length === 0) { toast.error("مفيش باركود أو نسخ للطباعة"); return; }
    const css = `@page{size:${w}mm ${h}mm;margin:0}*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial,sans-serif;color:#000}
      .l{width:${w}mm;height:${h}mm;padding:1mm 1.5mm;text-align:center;page-break-after:always;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between}
      .s{font-size:6pt}.n{font-size:8pt;font-weight:800;line-height:1.1;max-height:2.3em;overflow:hidden}.v{font-size:8pt;font-weight:700}
      .b svg{width:100%;height:${Math.round(h * 0.38)}mm;display:block}.c{font-size:6.5pt;letter-spacing:.5px}.p{font-size:10pt;font-weight:900}`;
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.appendChild(frame);
    const doc = frame.contentDocument!;
    doc.open(); doc.write(`<html dir="rtl"><head><meta charset="utf-8"><style>${css}</style></head><body>${labels.join("")}</body></html>`); doc.close();
    setTimeout(() => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 2000); }, 250);
  };

  // ===== محرر المقاسات والألوان (شبكة سريعة) =====
  const [axSizes, setAxSizes] = useState<string[]>([]);
  const [axColors, setAxColors] = useState<string[]>([]);
  const [customSize, setCustomSize] = useState("");
  const [customColor, setCustomColor] = useState("");
  const [fillAll, setFillAll] = useState("");
  const SIZE_PRESETS = [
    { title: "حروف", items: ["XS", "S", "M", "L", "XL", "XXL", "3XL"] },
    { title: "أرقام", items: ["36", "38", "40", "42", "44", "46", "48"] },
    { title: "أطفال", items: ["2", "4", "6", "8", "10", "12", "14"] },
    { title: "عام", items: ["فري سايز"] },
  ];
  const COLOR_PRESETS = ["أسود", "أبيض", "رمادي", "كحلي", "أحمر", "أزرق", "أخضر", "بيج", "بني", "وردي"];
  const uniq = (a: string[]) => Array.from(new Set(a));
  const buildGrid = (sizes: string[], colors: string[], existing: any[]) => {
    const S = sizes.length ? sizes : [""], C = colors.length ? colors : [""];
    const out: any[] = [];
    for (const sz of S) for (const c of C) {
      if (!sz && !c) continue;
      const ex = existing.find((v: any) => (v.size || "") === sz && (v.color || "") === c);
      out.push(ex || { id: localId("var"), size: sz, color: c, stock: 0, barcode: genBarcode(), price: "" });
    }
    return out;
  };
  useEffect(() => {
    if (!open) return;
    const vs = form.variants || [];
    setAxSizes(uniq(vs.map((v: any) => v.size || "").filter(Boolean)));
    setAxColors(uniq(vs.map((v: any) => v.color || "").filter(Boolean)));
    setCustomSize(""); setCustomColor(""); setFillAll("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const hasStockFor = (kind: "size" | "color", val: string) =>
    (form.variants || []).some((v: any) => (v[kind] || "") === val && Number(v.stock) > 0);
  const toggleAxis = (kind: "size" | "color", val: string) => {
    const cur = kind === "size" ? axSizes : axColors;
    const on = cur.includes(val);
    if (on && hasStockFor(kind, val) && !confirm(`فيه كمية في "${val}" — تمسحه؟`)) return;
    const next = on ? cur.filter(x => x !== val) : [...cur, val];
    const sizes = kind === "size" ? next : axSizes, colors = kind === "color" ? next : axColors;
    if (kind === "size") setAxSizes(next); else setAxColors(next);
    f("variants", buildGrid(sizes, colors, form.variants || []));
  };
  const addCustomAxis = (kind: "size" | "color") => {
    const raw = kind === "size" ? customSize : customColor;
    const vals = raw.split(/[,،]/).map(x => x.trim()).filter(Boolean);
    if (!vals.length) return;
    const cur = kind === "size" ? axSizes : axColors;
    const next = uniq([...cur, ...vals]);
    const sizes = kind === "size" ? next : axSizes, colors = kind === "color" ? next : axColors;
    if (kind === "size") { setAxSizes(next); setCustomSize(""); } else { setAxColors(next); setCustomColor(""); }
    f("variants", buildGrid(sizes, colors, form.variants || []));
  };
  const setCell = (size: string, color: string, val: string) =>
    f("variants", (form.variants || []).map((v: any) => (v.size || "") === size && (v.color || "") === color ? { ...v, stock: val } : v));
  const setVariantField = (id: string, key: string, val: any) =>
    f("variants", (form.variants || []).map((v: any) => v.id === id ? { ...v, [key]: val } : v));

  const { data: products = [] } = useQuery({ queryKey: ["products"], queryFn: getProducts, staleTime: 0 });
  const { data: categories = [] } = useQuery({ queryKey: ["categories"], queryFn: getCategories, staleTime: 0 });
  const { data: units = [] } = useQuery({ queryKey: ["units"], queryFn: getUnits, staleTime: 0 });
  const [manageUnitOpen, setManageUnitOpen] = useState(false);
  const [unitEditing, setUnitEditing] = useState<string | null>(null);
  const [unitEditValue, setUnitEditValue] = useState("");
  const [newUnit, setNewUnit] = useState("");
  const [addUnitMode, setAddUnitMode] = useState(false);

  const save = useMutation({
    mutationFn: async () => {
      // الحقول المهمة إجبارية: الاسم، الفئة، سعر الشراء، سعر البيع، الكمية (+ بيانات الجهاز لو المنتج موبايل/تابلت)
      const missing: string[] = [];
      if (!String(form.name || "").trim()) missing.push("اسم المنتج");
      if (!String(form.category || "").trim()) missing.push("الفئة");
      if (isDeviceCategory(form.category)) {
        if (!String(form.brand || "").trim()) missing.push("الماركة");
        if (!String(form.model || "").trim()) missing.push("الموديل");
        if (!form.condition) missing.push("الحالة (جديد / مستعمل)");
      }
      if (!(Number(form.cost_price) > 0)) missing.push("سعر الشراء");
      if (!(Number(form.sell_price) > 0)) missing.push("سعر البيع");
      if (!edit && !(Number(form.stock) > 0)) missing.push("الكمية");
      if (missing.length) throw new Error("لازم تكمل: " + missing.join("، "));
      const variants = form.has_variants
        ? (form.variants || []).map((v: any) => ({
            ...v, stock: Number(v.stock) || 0,
            barcode: v.barcode || genBarcode(),
            price: v.price === "" || v.price == null ? null : Number(v.price),
          }))
        : [];
      
      const payload = {
        ...form, sku: form.sku || null, category: form.category || null, barcode: form.barcode || null, image: form.image || null, image_thumb: form.image_thumb || null,
        cost_price: Number(form.cost_price), sell_price: Number(form.sell_price), min_stock: Number(form.min_stock),
        has_variants: false, variants: [],
        brand: (form.brand || "").trim() || null, model: (form.model || "").trim() || null,
        storage_ram: (form.storage_ram || "").trim() || null, color: (form.color || "").trim() || null,
        condition: form.condition || "new",
        battery_health: (form.battery_health || "").toString().trim() || null,
        network: (form.network || "").trim() || null, region: (form.region || "").trim() || null,
        has_box: !!form.has_box, has_charger: !!form.has_charger,
        device_notes: (form.device_notes || "").trim() || null,
        attrs: form.attrs || {},
        stock: Number(form.stock),
      };
      const row = await saveProductOffline(payload, edit?.id);
      if (form.category) await addCategory(form.category);
      await logAudit({
        entity: "product", entityId: edit?.id || row?.id, action: edit ? "update" : "create",
        summary: `${edit ? "تعديل" : "إضافة"} منتج: ${form.name}`, before: edit || null, after: payload,
      });
    },
    onSuccess: () => { toast.success(edit ? "تم التحديث" : "تمت الإضافة"); qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["categories"] }); setOpen(false); setEdit(null); setForm(empty); },
    onError: (e: any) => toast.error(e.message),
  });

  const del = async (id: string) => {
    if (!confirm("حذف المنتج؟")) return;
    const p = products.find((x: any) => x.id === id);
    await deleteProductOffline(id);
    await logAudit({ entity: "product", entityId: id, action: "delete", summary: `حذف منتج: ${p?.name || id}`, before: p });
    qc.invalidateQueries({ queryKey: ["products"] });
    toast.success("تم الحذف");
  };

  const allCats = useMemo(() => ["الكل", ...categories], [categories]);
  const filtered = products.filter((p: any) => {
    const q = search.toLowerCase();
    const matchQ = !q || p.name?.toLowerCase().includes(q) || p.sku?.toLowerCase().includes(q) || p.barcode?.toLowerCase().includes(q);
    const matchCat = filterCat === "الكل" || p.category === filterCat;
    return matchQ && matchCat;
  });
  const currency = store?.currency || "ج.م";
  const f = (k: string, v: any) => setForm((p: any) => ({ ...p, [k]: v }));

  const handleAddCat = async () => {
    if (!newCat.trim()) return;
    await addCategory(newCat.trim());
    await logAudit({ entity: "category", action: "create", summary: `إضافة تصنيف: ${newCat.trim()}` });
    qc.invalidateQueries({ queryKey: ["categories"] });
    f("category", newCat.trim());
    setNewCat(""); setAddCatMode(false);
    toast.success("تمت إضافة الفئة");
  };

  const handleRenameCat = async (oldName: string) => {
    if (!catEditValue.trim() || catEditValue.trim() === oldName) { setCatEditing(null); return; }
    await renameCategory(oldName, catEditValue.trim());
    await logAudit({ entity: "category", action: "update", summary: `إعادة تسمية تصنيف: ${oldName} → ${catEditValue.trim()}` });
    qc.invalidateQueries({ queryKey: ["categories"] });
    qc.invalidateQueries({ queryKey: ["products"] });
    setCatEditing(null);
    toast.success("تم تعديل اسم الفئة");
  };

  const handleDeleteCat = async (name: string) => {
    const affected = products.filter((p: any) => p.category === name).length;
    if (!confirm(affected > 0 ? `حذف فئة "${name}"؟ سيصبح ${affected} منتج بدون تصنيف.` : `حذف فئة "${name}"؟`)) return;
    await deleteCategoryCascade(name);
    await logAudit({ entity: "category", action: "delete", summary: `حذف تصنيف: ${name}` });
    qc.invalidateQueries({ queryKey: ["categories"] });
    qc.invalidateQueries({ queryKey: ["products"] });
    if (filterCat === name) setFilterCat("الكل");
    toast.success("تم حذف الفئة");
  };

  const exportProductsCsv = () => {
    downloadCsv("المنتجات.csv", products.map((p: any) => ({
      الاسم: p.name, الكود: p.sku || "", الفئة: p.category || "", الوحدة: p.unit || "",
      "سعر الشراء": p.cost_price, "سعر البيع": p.sell_price, الكمية: p.stock, "حد التنبيه": p.min_stock, الباركود: p.barcode || "",
    })));
  };

  const importProductsCsv = async (file: File) => {
    setImporting(true);
    try {
      const text = await file.text();
      const rows = parseCsv(text);
      let count = 0;
      for (const r of rows) {
        const name = r["الاسم"] || r["name"] || r["Name"];
        if (!name) continue;
        const payload = {
          name,
          sku: r["الكود"] || r["sku"] || null,
          category: r["الفئة"] || r["category"] || null,
          unit: r["الوحدة"] || r["unit"] || null,
          cost_price: Number(r["سعر الشراء"] || r["cost_price"] || 0),
          sell_price: Number(r["سعر البيع"] || r["sell_price"] || 0),
          stock: Number(r["الكمية"] || r["stock"] || 0),
          min_stock: Number(r["حد التنبيه"] || r["min_stock"] || 5),
          barcode: r["الباركود"] || r["barcode"] || null,
        };
        await saveProductOffline(payload);
        if (payload.category) await addCategory(payload.category);
        count++;
      }
      await logAudit({ entity: "product", action: "create", summary: `استيراد ${count} منتج من ملف Excel/CSV` });
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["categories"] });
      toast.success(`تم استيراد ${count} منتج`);
    } catch (e: any) {
      toast.error("فشل الاستيراد — تأكد من صيغة الملف");
    } finally { setImporting(false); }
  };

  const handleAddUnit = async () => {
    if (!newUnit.trim()) return;
    await addUnit(newUnit.trim());
    await logAudit({ entity: "unit", action: "create", summary: `إضافة وحدة بيع: ${newUnit.trim()}` });
    qc.invalidateQueries({ queryKey: ["units"] });
    f("unit", newUnit.trim());
    setNewUnit(""); setAddUnitMode(false);
    toast.success("تمت إضافة الوحدة");
  };
  const handleRenameUnit = async (oldName: string) => {
    if (!unitEditValue.trim() || unitEditValue.trim() === oldName) { setUnitEditing(null); return; }
    await renameUnit(oldName, unitEditValue.trim());
    await logAudit({ entity: "unit", action: "update", summary: `إعادة تسمية وحدة: ${oldName} → ${unitEditValue.trim()}` });
    qc.invalidateQueries({ queryKey: ["units"] });
    qc.invalidateQueries({ queryKey: ["products"] });
    setUnitEditing(null);
    toast.success("تم تعديل اسم الوحدة");
  };
  const handleDeleteUnit = async (name: string) => {
    const affected = products.filter((p: any) => p.unit === name).length;
    if (!confirm(affected > 0 ? `حذف وحدة "${name}"؟ سيصبح ${affected} منتج بدون وحدة.` : `حذف وحدة "${name}"؟`)) return;
    await deleteUnitCascade(name);
    await logAudit({ entity: "unit", action: "delete", summary: `حذف وحدة بيع: ${name}` });
    qc.invalidateQueries({ queryKey: ["units"] });
    qc.invalidateQueries({ queryKey: ["products"] });
    toast.success("تم حذف الوحدة");
  };

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-2xl font-bold flex items-center gap-2"><Package className="text-primary" /> المنتجات <Badge>{products.length}</Badge></h1>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" onClick={exportProductsCsv}><Download className="h-4 w-4 ml-1" /> تصدير Excel</Button>
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={importing}>
            <Upload className="h-4 w-4 ml-1" /> {importing ? "جاري الاستيراد..." : "استيراد Excel"}
          </Button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) importProductsCsv(f); e.target.value = ""; }} />
          <Button onClick={() => { setEdit(null); setForm(empty); setOpen(true); }}><Plus className="h-4 w-4 ml-1" /> منتج جديد</Button>
        </div>
      </div>

      {/* Search & filter */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="بحث بالاسم أو الكود..." value={search} onChange={e => setSearch(e.target.value)} className="pr-9" />
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {allCats.map(c => (
            <button key={c} onClick={() => setFilterCat(c)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-colors ${filterCat === c ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-muted"}`}>
              {c}
            </button>
          ))}
          <button onClick={() => setManageCatOpen(true)}
            className="px-2.5 py-1.5 rounded-full text-sm border border-dashed border-border hover:bg-muted text-muted-foreground flex items-center gap-1" title="إدارة الفئات">
            <Settings2 className="h-3.5 w-3.5" /> إدارة الفئات
          </button>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr className="text-right">
                <th className="p-3">المنتج</th><th className="p-3">الفئة</th>
                <th className="p-3">سعر الشراء</th><th className="p-3">سعر البيع</th>
                <th className="p-3">الربح</th><th className="p-3">المخزون</th><th className="p-3">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p: any) => {
                const profit = Number(p.sell_price) - Number(p.cost_price);
                return (
                  <tr key={p.id} className="border-t hover:bg-muted/30">
                    <td className="p-3"><div className="flex items-center gap-2">{(p.image_thumb || p.image) && <img src={p.image_thumb || p.image} alt="" className="h-10 w-10 rounded object-cover shrink-0" />}<div><div className="font-medium">{p.name}{[p.brand, p.model].filter(Boolean).length ? <span className="text-xs text-muted-foreground font-normal"> · {[p.brand, p.model].filter(Boolean).join(" ")}</span> : null}</div>{p.sku && <div className="text-xs text-muted-foreground">{p.sku}</div>}</div></div></td>
                    <td className="p-3"><Badge variant="outline" className="flex items-center gap-1 w-fit"><Tag className="h-3 w-3" />{p.category || "—"}</Badge>{p.unit && <div className="text-xs text-muted-foreground mt-1">{p.unit}</div>}</td>
                    <td className="p-3 text-muted-foreground">{fmt(p.cost_price, currency)}</td>
                    <td className="p-3 font-bold text-primary">{fmt(p.sell_price, currency)}</td>
                    <td className="p-3"><span className={profit >= 0 ? "text-green-600 font-semibold" : "text-red-500"}>{fmt(profit, currency)}</span></td>
                    <td className="p-3"><Badge variant={p.stock > p.min_stock ? "secondary" : p.stock > 0 ? "outline" : "destructive"}>{p.stock}{p.unit ? " " + p.unit : ""}</Badge></td>
                    <td className="p-3">
                      <div className="flex gap-1">
                        <Button size="icon" variant="ghost" className="h-8 w-8" title="طباعة ستيكرات باركود" onClick={() => openLabels(p)}><Printer className="h-3.5 w-3.5" /></Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => { setEdit(p); setForm(p); setOpen(true); }}><Pencil className="h-3.5 w-3.5" /></Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => del(p.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && <tr><td colSpan={7} className="p-12 text-center text-muted-foreground">لا توجد منتجات</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add/Edit Dialog */}
      <Dialog open={open} onOpenChange={o => { setOpen(o); if (!o) { setEdit(null); setForm(empty); setAddCatMode(false); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{edit ? "تعديل منتج" : "إضافة منتج جديد"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><Label>اسم المنتج *</Label><Input value={form.name} onChange={e => f("name", e.target.value)} placeholder="اسم المنتج" /></div>
            <div className="col-span-2">
              <Label>صورة المنتج (اختياري)</Label>
              <div className="flex items-center gap-2 mt-1">
                <div className="h-16 w-16 rounded-lg border bg-muted overflow-hidden flex items-center justify-center shrink-0">
                  {form.image ? <img src={form.image} alt="" className="h-full w-full object-cover" /> : <Package className="h-6 w-6 text-muted-foreground" />}
                </div>
                <label className="inline-flex items-center gap-1 h-10 px-3 rounded-md border bg-background text-sm cursor-pointer">
                  <Camera className="h-4 w-4" /> تصوير
                  <input type="file" accept="image/*" capture="environment" className="hidden"
                    onChange={async e => { const fl = e.target.files?.[0]; e.target.value = ""; if (!fl) return; try { const big = await fileToJpeg(fl); const th = await fileToThumb(fl); setForm((prev: any) => ({ ...prev, image: big, image_thumb: th })); } catch { toast.error("تعذر قراءة الصورة"); } }} />
                </label>
                <label className="inline-flex items-center gap-1 h-10 px-3 rounded-md border bg-background text-sm cursor-pointer">
                  <ImagePlus className="h-4 w-4" /> من المعرض
                  <input type="file" accept="image/*" className="hidden"
                    onChange={async e => { const fl = e.target.files?.[0]; e.target.value = ""; if (!fl) return; try { const big = await fileToJpeg(fl); const th = await fileToThumb(fl); setForm((prev: any) => ({ ...prev, image: big, image_thumb: th })); } catch { toast.error("تعذر قراءة الصورة"); } }} />
                </label>
                {form.image && <Button type="button" variant="ghost" size="sm" onClick={() => setForm((prev: any) => ({ ...prev, image: "", image_thumb: "" }))}>مسح</Button>}
              </div>
            </div>
            <div><Label>الكود (SKU)</Label><Input value={form.sku || ""} onChange={e => f("sku", e.target.value)} /></div>
            <div><Label>الباركود</Label>
              <div className="flex gap-1">
                <Input value={form.barcode || ""} onChange={e => f("barcode", e.target.value)} className="flex-1" />
                <BarcodeScanButton onDetected={(code) => { f("barcode", code); toast.success("تم مسح الباركود"); }} />
              </div>
            </div>
            <div className="col-span-2">
              <Label>الفئة</Label>
              {addCatMode ? (
                <div className="flex gap-2 mt-1">
                  <Input value={newCat} onChange={e => setNewCat(e.target.value)} placeholder="اسم الفئة الجديدة" onKeyDown={e => e.key === "Enter" && handleAddCat()} autoFocus />
                  <Button onClick={handleAddCat} size="sm">إضافة</Button>
                  <Button variant="outline" size="sm" onClick={() => setAddCatMode(false)}>إلغاء</Button>
                </div>
              ) : (
                <div className="flex gap-2 mt-1">
                  <Select value={form.category || ""} onValueChange={v => f("category", v)}>
                    <SelectTrigger className="flex-1"><SelectValue placeholder="اختر الفئة" /></SelectTrigger>
                    <SelectContent>
                      {categories.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button variant="outline" size="sm" onClick={() => setAddCatMode(true)} title="إضافة فئة جديدة"><Plus className="h-4 w-4" /></Button>
                </div>
              )}
            </div>
            <div>
              <div className="flex items-center justify-between">
                <Label>وحدة البيع</Label>
                <button type="button" className="text-xs text-primary hover:underline" onClick={() => setManageUnitOpen(true)}>إدارة الوحدات</button>
              </div>
              {addUnitMode ? (
                <div className="flex gap-2 mt-1">
                  <Input value={newUnit} onChange={e => setNewUnit(e.target.value)} placeholder="اسم الوحدة (كرتونة، طن...)" onKeyDown={e => e.key === "Enter" && handleAddUnit()} autoFocus />
                  <Button onClick={handleAddUnit} size="sm">إضافة</Button>
                  <Button variant="outline" size="sm" onClick={() => setAddUnitMode(false)}>إلغاء</Button>
                </div>
              ) : (
                <div className="flex gap-2 mt-1">
                  <Select value={form.unit || ""} onValueChange={v => f("unit", v)}>
                    <SelectTrigger className="flex-1"><SelectValue placeholder="اختر الوحدة" /></SelectTrigger>
                    <SelectContent>
                      {units.map((u: string) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button variant="outline" size="sm" onClick={() => setAddUnitMode(true)} title="إضافة وحدة جديدة"><Plus className="h-4 w-4" /></Button>
                </div>
              )}
            </div>
            <div><Label>سعر الشراء *</Label><Input type="number" value={form.cost_price} onChange={e => f("cost_price", e.target.value)} /></div>
            <div><Label>سعر البيع *</Label><Input type="number" value={form.sell_price} onChange={e => f("sell_price", e.target.value)} /></div>
            <div><Label>الكمية * {form.unit ? `(${form.unit})` : ""}</Label><Input type="number" step="any" inputMode="decimal" value={form.stock} onChange={e => f("stock", e.target.value)} /></div>
            <div><Label>حد التنبيه</Label><Input type="number" step="any" value={form.min_stock} onChange={e => f("min_stock", e.target.value)} /></div>

            {isDeviceCategory(form.category) && (
            <div className="col-span-2 mt-1 rounded-lg border bg-muted/30 p-3">
              <div className="text-sm font-semibold mb-2">بيانات الجهاز <span className="text-xs font-normal text-muted-foreground">(المعلَّم بـ * إجباري، والباقي اختياري)</span></div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>الماركة *</Label>
                  <Input list="brand-list" value={form.brand || ""} onChange={e => f("brand", e.target.value)} placeholder="سامسونج، هواوي..." />
                  <datalist id="brand-list">
                    {["سامسونج","هواوي","شاومي","أوبو","ريلمي","أبل","إنفينكس","تكنو","فيفو","نوكيا","أخرى"].map(b => <option key={b} value={b} />)}
                  </datalist>
                </div>
                <div><Label>الموديل *</Label><Input value={form.model || ""} onChange={e => f("model", e.target.value)} placeholder="Y9 Prime" /></div>
                <div><Label>الذاكرة / الرام</Label><Input value={form.storage_ram || ""} onChange={e => f("storage_ram", e.target.value)} placeholder="128 جيجا / 4 رام" /></div>
                <div><Label>اللون</Label><Input value={form.color || ""} onChange={e => f("color", e.target.value)} placeholder="أسود، أزرق..." /></div>
                <div>
                  <Label>الحالة *</Label>
                  <Select value={form.condition || "new"} onValueChange={v => f("condition", v)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="new">جديد</SelectItem>
                      <SelectItem value="used">مستعمل</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div><Label>الضمان (شهور)</Label><Input type="number" inputMode="numeric" value={form.warranty_months || 0} onChange={e => f("warranty_months", e.target.value)} /></div>
                <div><Label>صحة البطارية %</Label><Input type="number" inputMode="numeric" value={form.battery_health || ""} onChange={e => f("battery_health", e.target.value)} placeholder="مثال: 89" /></div>
                <div>
                  <Label>الشبكة</Label>
                  <Select value={form.network || ""} onValueChange={v => f("network", v)}>
                    <SelectTrigger><SelectValue placeholder="اختياري" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="4G">4G</SelectItem>
                      <SelectItem value="5G">5G</SelectItem>
                      <SelectItem value="3G">3G</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div><Label>المنطقة / النسخة</Label><Input value={form.region || ""} onChange={e => f("region", e.target.value)} placeholder="خليجي، عالمي، صيني..." /></div>
                <div><Label>السيريال / الكود</Label><Input value={form.serial_code || ""} onChange={e => f("serial_code", e.target.value)} placeholder="يكتبه صاحب المحل" /></div>
                <div className="col-span-2 flex items-center gap-4 pt-1">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4" checked={!!form.has_box} onChange={e => f("has_box", e.target.checked)} /> معاه العلبة
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4" checked={!!form.has_charger} onChange={e => f("has_charger", e.target.checked)} /> معاه الشاحن
                  </label>
                </div>
                <div className="col-span-2"><Label>ملاحظات على الجهاز</Label><Input value={form.device_notes || ""} onChange={e => f("device_notes", e.target.value)} placeholder="خدش بسيط، بطارية متغيرة..." /></div>
              </div>
            </div>
            )}

            {!isDeviceCategory(form.category) && schemaFor(form.category) && (
              <div className="col-span-2 mt-1 rounded-lg border bg-muted/30 p-3">
                <div className="text-sm font-semibold mb-2">
                  {schemaFor(form.category)!.title}{" "}
                  <span className="text-xs font-normal text-muted-foreground">(كلها اختيارية)</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {schemaFor(form.category)!.fields.map(fd => (
                    <div key={fd.key}>
                      <Label>{fd.label}</Label>
                      {fd.type === "select" ? (
                        <Select
                          value={(form.attrs || {})[fd.key] || ""}
                          onValueChange={v => setForm((p: any) => ({ ...p, attrs: { ...(p.attrs || {}), [fd.key]: v } }))}
                        >
                          <SelectTrigger><SelectValue placeholder="اختياري" /></SelectTrigger>
                          <SelectContent>
                            {(fd.options || []).map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Input
                          type={fd.type === "number" ? "number" : "text"}
                          inputMode={fd.type === "number" ? "numeric" : undefined}
                          value={(form.attrs || {})[fd.key] ?? ""}
                          placeholder={fd.placeholder}
                          onChange={e => setForm((p: any) => ({ ...p, attrs: { ...(p.attrs || {}), [fd.key]: e.target.value } }))}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}


            {form.cost_price > 0 && form.sell_price > 0 && (
              <div className="col-span-2 bg-muted/50 rounded-lg p-3 text-sm">
                <span className="text-muted-foreground">الربح المتوقع: </span>
                <span className={`font-bold ${Number(form.sell_price) - Number(form.cost_price) >= 0 ? "text-green-600" : "text-red-500"}`}>
                  {fmt(Number(form.sell_price) - Number(form.cost_price), currency)} ({Number(form.cost_price) > 0 ? ((( Number(form.sell_price) - Number(form.cost_price)) / Number(form.cost_price)) * 100).toFixed(1) : 0}%)
                </span>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>إلغاء</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>حفظ</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Manage Categories Dialog */}
      {/* طباعة ستيكرات الباركود */}
      <Dialog open={!!labelProduct} onOpenChange={o => { if (!o) setLabelProduct(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Printer className="h-4 w-4" /> ستيكرات: {labelProduct?.name}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs">مقاس الستيكر</Label>
              <Select value={labelSize} onValueChange={setLabelSize}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="50x30">50 × 30 مم</SelectItem>
                  <SelectItem value="40x25">40 × 25 مم</SelectItem>
                  <SelectItem value="58x40">58 × 40 مم</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="border rounded divide-y max-h-64 overflow-auto">
              {labelRows(labelProduct).map((r: any) => (
                <div key={r.key} className="flex items-center gap-2 p-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{r.title || labelProduct?.name}</div>
                    <div className="text-[10px] text-muted-foreground" dir="ltr">{r.barcode || "مفيش باركود"}</div>
                  </div>
                  <Input type="number" min="0" className="w-20 h-8 text-center" disabled={!r.barcode}
                    value={labelCopies[r.key] ?? "0"} onChange={e => setLabelCopies(c => ({ ...c, [r.key]: e.target.value }))} />
                </div>
              ))}
            </div>
            <div className="text-xs text-muted-foreground">عدد النسخ مضبوط على الكمية الموجودة، وتقدر تغيّره لكل قطعة.</div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLabelProduct(null)}>إغلاق</Button>
            <Button onClick={printLabels}><Printer className="h-4 w-4 ml-1" /> طباعة</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={manageCatOpen} onOpenChange={o => { setManageCatOpen(o); if (!o) setCatEditing(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>إدارة الفئات</DialogTitle></DialogHeader>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {categories.length === 0 && <div className="text-sm text-muted-foreground text-center py-4">لا توجد فئات بعد — أضف فئة من نموذج المنتج</div>}
            {categories.map((c: string) => (
              <div key={c} className="flex items-center gap-2 p-2 rounded-lg border">
                {catEditing === c ? (
                  <>
                    <Input value={catEditValue} onChange={e => setCatEditValue(e.target.value)} className="h-8 flex-1"
                      onKeyDown={e => e.key === "Enter" && handleRenameCat(c)} autoFocus />
                    <Button size="sm" className="h-8" onClick={() => handleRenameCat(c)}>حفظ</Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setCatEditing(null)}><X className="h-3.5 w-3.5" /></Button>
                  </>
                ) : (
                  <>
                    <span className="flex-1 text-sm font-medium">{c}</span>
                    <span className="text-xs text-muted-foreground">{products.filter((p: any) => p.category === c).length} منتج</span>
                    <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => { setCatEditing(c); setCatEditValue(c); }}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => handleDeleteCat(c)}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="flex gap-2 pt-2 border-t">
            <Input value={newCat} onChange={e => setNewCat(e.target.value)} placeholder="اسم فئة جديدة" onKeyDown={e => e.key === "Enter" && handleAddCat()} />
            <Button onClick={handleAddCat}><Plus className="h-4 w-4" /></Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Manage Units Dialog */}
      <Dialog open={manageUnitOpen} onOpenChange={o => { setManageUnitOpen(o); if (!o) setUnitEditing(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>إدارة وحدات البيع</DialogTitle></DialogHeader>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {units.length === 0 && <div className="text-sm text-muted-foreground text-center py-4">لا توجد وحدات بعد — مثال: قطعة، كرتونة، علبة</div>}
            {units.map((u: string) => (
              <div key={u} className="flex items-center gap-2 p-2 rounded-lg border">
                {unitEditing === u ? (
                  <>
                    <Input value={unitEditValue} onChange={e => setUnitEditValue(e.target.value)} className="h-8 flex-1"
                      onKeyDown={e => e.key === "Enter" && handleRenameUnit(u)} autoFocus />
                    <Button size="sm" className="h-8" onClick={() => handleRenameUnit(u)}>حفظ</Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setUnitEditing(null)}><X className="h-3.5 w-3.5" /></Button>
                  </>
                ) : (
                  <>
                    <span className="flex-1 text-sm font-medium">{u}</span>
                    <span className="text-xs text-muted-foreground">{products.filter((p: any) => p.unit === u).length} منتج</span>
                    <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => { setUnitEditing(u); setUnitEditValue(u); }}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => handleDeleteUnit(u)}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="flex gap-2 pt-2 border-t">
            <Input value={newUnit} onChange={e => setNewUnit(e.target.value)} placeholder="اسم وحدة جديدة" onKeyDown={e => e.key === "Enter" && handleAddUnit()} />
            <Button onClick={handleAddUnit}><Plus className="h-4 w-4" /></Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
