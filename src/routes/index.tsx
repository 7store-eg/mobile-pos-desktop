import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  Plus, Minus, Trash2, Search, ShoppingCart, Receipt, User,
  CreditCard, Banknote, ArrowLeftRight, Calendar, Package, Percent, X, ChevronDown, Wallet, AlertCircle, Shirt,
} from "lucide-react";
import { toast } from "sonner";
import { fmt } from "@/lib/format";
import { useStoreSettings } from "@/hooks/useStore";
import { useNavigate } from "@tanstack/react-router";
import { BarcodeScanButton } from "@/components/BarcodeScanButton";
import { createInvoiceOffline, getCustomers, getProducts, isOnline, LOCAL_ONLY, autoSaveCustomer, variantLabel } from "@/lib/offlineDb";

export const Route = createFileRoute("/")({ component: Cashier });

// صوت تأكيد/خطأ عند مسح الباركود
let _audioCtx: any = null;
const beep = (ok = true) => {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    _audioCtx = _audioCtx || new AC();
    const o = _audioCtx.createOscillator(), g = _audioCtx.createGain();
    o.connect(g); g.connect(_audioCtx.destination);
    o.frequency.value = ok ? 1000 : 280; g.gain.value = 0.06;
    o.start(); o.stop(_audioCtx.currentTime + (ok ? 0.07 : 0.28));
  } catch {}
};

// cartKey يفرّق بين نفس المنتج لو اتباع مرتين بطريقتين مختلفتين (مثلاً مرة بالكيلو ومرة عبوة كاملة)
type CartItem = {
  cartKey: string; id: string; name: string; price: number; qty: number; stock: number;
  unitLabel?: string; // مقاس/لون — بيتعرض جنب اسم الصنف
  variantId?: string;
  unit?: string; // قطعة / كرتونة
  stockPerQty: number; // كل وحدة من qty بتستهلك قد ايه من مخزون المنتج الأساسي
  step: number; // خطوة الزيادة/النقصان لل +/-
};

function Cashier() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data: store } = useStoreSettings();
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discount, setDiscount] = useState(0);
  const [paid, setPaid] = useState(0);
  const [customer, setCustomer] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [showCustomerList, setShowCustomerList] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card" | "transfer" | "installment" | "debt">("cash");
  const [debtPaid, setDebtPaid] = useState(0);
  const [installmentMonths, setInstallmentMonths] = useState(6);
  const [category, setCategory] = useState<string>("الكل");
  const customerRef = useRef<HTMLDivElement>(null);

  const { data: products = [] } = useQuery({
    queryKey: ["products"],
    networkMode: "always",
    queryFn: getProducts,
  });

  const { data: pastCustomers = [] } = useQuery({
    queryKey: ["customers"],
    networkMode: "always",
    queryFn: getCustomers,
  });

  const categories = useMemo(() => {
    const set = new Set<string>(["الكل"]);
    products.forEach((p: any) => p.category && set.add(p.category));
    return Array.from(set);
  }, [products]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    let list = products as any[];
    if (category !== "الكل") list = list.filter((p) => p.category === category);
    if (s) list = list.filter((p) =>
      p.name?.toLowerCase().includes(s) || p.sku?.toLowerCase().includes(s) || p.barcode?.toLowerCase().includes(s) ||
      (p.variants || []).some((v: any) => String(v.barcode || "").toLowerCase().includes(s))
    );
    return list;
  }, [products, search, category]);

  const filteredCustomers = useMemo(() => {
    const s = customer.trim().toLowerCase();
    if (!s) return pastCustomers.slice(0, 8);
    return pastCustomers.filter((c) => c.name.toLowerCase().includes(s)).slice(0, 8);
  }, [pastCustomers, customer]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (customerRef.current && !customerRef.current.contains(e.target as Node)) setShowCustomerList(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const [variantProduct, setVariantProduct] = useState<any>(null); // المنتج اللي بنختار له المقاس واللون
  const [pickSize, setPickSize] = useState<string>("");
  const [pickColor, setPickColor] = useState<string>("");

  const addPlainToCart = (p: any, opts?: { variant?: any }) => {
    const v = opts?.variant;
    const stock = v ? Number(v.stock) : Number(p.stock);
    const label = v ? variantLabel(v) : undefined;
    const cartKey = v ? `${p.id}:${v.id}` : p.id;
    setCart((c) => {
      const ex = c.find((x) => x.cartKey === cartKey);
      if (ex) {
        if (ex.qty + 1 > stock) { toast.error("الكمية غير متوفرة"); return c; }
        return c.map((x) => x.cartKey === cartKey ? { ...x, qty: x.qty + 1 } : x);
      }
      if (stock <= 0) { toast.error("الكمية غير متوفرة"); return c; }
      return [...c, { cartKey, id: p.id, name: p.name, price: v && Number(v.price) > 0 ? Number(v.price) : Number(p.sell_price), qty: 1, stock, unitLabel: label || p.model || undefined, unit: p.unit || "قطعة", variantId: v?.id, stockPerQty: 1, step: 1 }];
    });
  };

  const addToCart = (p: any) => {
    if (p.stock <= 0) { toast.error("المنتج غير متوفر"); return; }
    if (p.has_variants && (p.variants || []).length > 0) {
      setVariantProduct(p); setPickSize(""); setPickColor("");
      return;
    }
    addPlainToCart(p);
  };

  const confirmVariantAdd = () => {
    const p = variantProduct;
    if (!p) return;
    const vs: any[] = p.variants || [];
    const sizes = [...new Set(vs.map((v) => v.size || ""))];
    const colors = [...new Set(vs.map((v) => v.color || ""))];
    if (sizes.length > 1 && !pickSize) { toast.error("اختار المقاس"); return; }
    if (colors.length > 1 && !pickColor) { toast.error("اختار اللون"); return; }
    const size = sizes.length === 1 ? sizes[0] : pickSize;
    const color = colors.length === 1 ? colors[0] : pickColor;
    const v = vs.find((x) => (x.size || "") === size && (x.color || "") === color);
    if (!v || Number(v.stock) <= 0) { toast.error("التركيبة دي مش متوفرة"); return; }
    addPlainToCart(p, { variant: v });
    setVariantProduct(null);
  };

  // ===== مسح الباركود (قارئ خارجي) =====
  // الباركود الخاص بمقاس/لون بيضيف القطعة دي بالظبط، وباركود المنتج العام بيفتح اختيار المقاس
  const tryExact = (code: string): boolean => {
    const nz = (x: any) => { const t = String(x ?? "").trim().toLowerCase(); return /^\d+$/.test(t) ? t.replace(/^0+/, "") : t; };
    const c = nz(code);
    if (!c) return false;
    for (const p of products as any[]) {
      const v = (p.variants || []).find((x: any) => x.barcode && nz(x.barcode) === c);
      if (v) {
        if (Number(v.stock) <= 0) { beep(false); toast.error(`${p.name} (${variantLabel(v)}) خلصت`, { id: "scan" }); return true; }
        addPlainToCart(p, { variant: v }); beep(true);
        toast.success(`${p.name} — ${variantLabel(v)}`, { id: "scan", duration: 1200 });
        return true;
      }
    }
    const p = (products as any[]).find((x) => nz(x.barcode) === c || nz(x.sku) === c);
    if (p) { addToCart(p); beep(true); return true; }
    return false;
  };
  const handleScan = (code: string) => {
    if (!tryExact(code)) { beep(false); toast.error(`مفيش منتج بالكود ${code}`, { id: "scan" }); }
  };
  const scanBuf = useRef({ s: "", t: 0 });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const now = Date.now();
      if (now - scanBuf.current.t > 100) scanBuf.current.s = "";
      scanBuf.current.t = now;
      if (e.key === "Enter") {
        const code = scanBuf.current.s; scanBuf.current.s = "";
        if (code.length >= 3) { e.preventDefault(); handleScan(code); }
        return;
      }
      if (e.key.length === 1) scanBuf.current.s += e.key;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const updateQty = (cartKey: string, delta: number) => {
    setCart((c) => c.flatMap((x) => {
      if (x.cartKey !== cartKey) return [x];
      const q = Math.round((x.qty + delta * x.step) * 100) / 100;
      if (q <= 0) return [];
      const consumedElsewhere = 0;
      if (q * x.stockPerQty + consumedElsewhere > x.stock) { toast.error("تجاوزت المخزون"); return [x]; }
      return [{ ...x, qty: q }];
    }));
  };

  const setQty = (cartKey: string, qty: number) => {
    setCart((c) => c.map((x) => {
      if (x.cartKey !== cartKey) return x;
      const consumedElsewhere = 0;
      const maxQty = Math.max(x.step, (x.stock - consumedElsewhere) / x.stockPerQty);
      return { ...x, qty: Math.min(Math.max(x.step, qty), maxQty) };
    }));
  };

  const subtotal = cart.reduce((s, x) => s + x.price * x.qty, 0);
  const taxRate = Number(store?.tax_rate || 0);
  const tax = (subtotal - discount) * (taxRate / 100);
  const total = Math.max(0, subtotal - discount + tax);
  const change = Math.max(0, paid - total);
  const currency = store?.currency || "ج.م";
  const isInstallment = paymentMethod === "installment";
  const isDebt = paymentMethod === "debt";
  const monthlyAmount = isInstallment && installmentMonths > 0 ? total / installmentMonths : 0;

  useEffect(() => { if (!isInstallment && !isDebt) setPaid(total); else if (isDebt) { setPaid(debtPaid); } else setPaid(0); }, [total, isInstallment, isDebt]);

  // Keyboard: F2 = focus search, F4 = checkout
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") { e.preventDefault(); (document.getElementById("search-input") as HTMLInputElement)?.focus(); }
      if (e.key === "F4" && cart.length > 0) { e.preventDefault(); checkout(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const checkout = async (printAfter = true) => {
    if (cart.length === 0) { toast.error("السلة فارغة"); return; }
    if ((isInstallment || isDebt) && !customer) { toast.error(isDebt ? "اكتب اسم العميل للمديونية" : "اكتب اسم العميل للتقسيط"); return; }

    const dueDate = isInstallment
      ? new Date(Date.now() + installmentMonths * 30 * 86400000).toISOString().slice(0, 10)
      : null;

    const invoicePayload = {
      customer_name: customer || null,
      customer_phone: customerPhone || null,
      subtotal, discount, tax, total,
      paid: isInstallment ? paid : isDebt ? debtPaid : total,
      payment_method: paymentMethod,
      status: "completed",
      is_installment: isInstallment,
      installment_months: isInstallment ? installmentMonths : null,
      installment_monthly: isInstallment ? monthlyAmount : null,
      due_date: dueDate,
    };

    const itemPayloads = cart.map((x) => ({
      product_id: x.id, product_name: x.name,
      quantity: x.qty, unit_price: x.price, total: x.price * x.qty,
      unit_label: x.unitLabel || null, unit: x.unit || "قطعة",
      stock_delta: x.qty * x.stockPerQty,
      variant_id: x.variantId || null,
    }));

    // Always write to local DB first; sync runs in the background.
    const inv = await createInvoiceOffline(invoicePayload, itemPayloads, products as any[]);
    if (customer) await autoSaveCustomer(customer, customerPhone || null);
    qc.invalidateQueries({ queryKey: ["products"] });
    qc.invalidateQueries({ queryKey: ["invoices"] });
    qc.invalidateQueries({ queryKey: ["customers"] });
    toast.success("تم حفظ الفاتورة");
    setCart([]); setDiscount(0); setCustomer(""); setCustomerPhone(""); setPaymentMethod("cash");
    if (printAfter) nav({ to: "/invoices/$id", params: { id: inv.id }, search: { print: 1 } as any });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 p-3 lg:min-h-[calc(100vh-3.5rem)] bg-gradient-to-br from-background via-background to-secondary/30">
      {/* PRODUCTS PANEL */}
      <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-2 min-h-0">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
            <Input
              id="search-input"
              autoFocus
              placeholder="امسح الباركود أو ابحث بالاسم/الكود... (F2)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !search.trim()) return;
                e.preventDefault();
                if (tryExact(search)) { setSearch(""); return; }
                if (filtered.length === 1) { addToCart(filtered[0]); setSearch(""); return; }
                if (filtered.length === 0) { beep(false); toast.error(`مفيش منتج بالكود ${search}`, { id: "scan" }); setSearch(""); }
              }}
              className="pr-11 h-12 text-base shadow-sm bg-card"
            />
            {search && (
              <button onClick={() => setSearch("")} className="absolute left-3 top-1/2 -translate-y-1/2">
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            )}
          </div>
          <BarcodeScanButton continuous onDetected={(c) => handleScan(c)} />
        </div>

        {/* Categories */}
        <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => setCategory(c)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium whitespace-nowrap border transition-all ${
                category === c
                  ? "bg-primary text-primary-foreground border-primary shadow-sm"
                  : "bg-card hover:bg-secondary border-border"
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <ScrollArea className="flex-1 rounded-xl border bg-card/50 shadow-sm">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 p-3">
            {filtered.map((p: any) => {
              const low = p.stock <= p.min_stock && p.stock > 0;
              const out = p.stock <= 0;
              // Category-based color palette
              const palette = [
                { bg: "from-blue-500/15 to-blue-500/5", icon: "text-blue-600", ring: "hover:border-blue-400" },
                { bg: "from-emerald-500/15 to-emerald-500/5", icon: "text-emerald-600", ring: "hover:border-emerald-400" },
                { bg: "from-amber-500/15 to-amber-500/5", icon: "text-amber-600", ring: "hover:border-amber-400" },
                { bg: "from-rose-500/15 to-rose-500/5", icon: "text-rose-600", ring: "hover:border-rose-400" },
                { bg: "from-purple-500/15 to-purple-500/5", icon: "text-purple-600", ring: "hover:border-purple-400" },
                { bg: "from-cyan-500/15 to-cyan-500/5", icon: "text-cyan-600", ring: "hover:border-cyan-400" },
                { bg: "from-orange-500/15 to-orange-500/5", icon: "text-orange-600", ring: "hover:border-orange-400" },
              ];
              const catKey = p.category || p.name || "";
              let hash = 0;
              for (let i = 0; i < catKey.length; i++) hash = (hash * 31 + catKey.charCodeAt(i)) >>> 0;
              const c = palette[hash % palette.length];
              return (
                <button
                  key={p.id}
                  onClick={() => addToCart(p)}
                  disabled={out}
                  className={`group relative text-right rounded-xl border-2 border-border bg-card ${c.ring} hover:shadow-xl hover:-translate-y-1 transition-all overflow-hidden flex flex-col disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:shadow-none`}
                >
                  {/* Stock badge top-left corner */}
                  <div className="absolute top-2 left-2 z-10 flex flex-col gap-1 items-start">
                    <Badge variant={out ? "destructive" : low ? "outline" : "secondary"} className="text-[10px] px-1.5 shadow-sm">
                      {out ? "نفد" : low ? `⚠ ${p.stock}` : `${p.stock}`}
                    </Badge>
                    {p.has_variants && (
                      <Badge variant="outline" className="text-[9px] px-1 bg-card/90 flex items-center gap-0.5">
                        <Shirt className="h-2.5 w-2.5" /> مقاسات
                      </Badge>
                    )}
                  </div>
                  {/* Image area with gradient */}
                  <div className={`aspect-square bg-gradient-to-br ${c.bg} flex items-center justify-center relative`}>
                    {(p.image_thumb || p.image) ? <img src={p.image_thumb || p.image} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <Package className={`h-14 w-14 ${c.icon} opacity-70 group-hover:scale-110 transition-transform`} />}
                    {p.category && (
                      <div className="absolute bottom-1 right-1 left-1 text-[9px] text-center text-muted-foreground bg-card/80 backdrop-blur rounded px-1 py-0.5 truncate">
                        {p.category}
                      </div>
                    )}
                  </div>
                  {/* Info */}
                  <div className="p-2.5 flex flex-col gap-1.5 flex-1">
                    <div className="font-semibold line-clamp-2 min-h-[2.4rem] text-sm leading-tight">{p.name}</div>
                    <div className="flex items-center justify-between mt-auto pt-1 border-t">
                      <span className="text-[10px] text-muted-foreground">{p.sku || ""}</span>
                      <span className="font-bold text-primary text-base">{fmt(p.sell_price, currency)}</span>
                    </div>
                  </div>
                  {/* Hover add indicator */}
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-primary scale-x-0 group-hover:scale-x-100 transition-transform origin-right" />
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="col-span-full text-center text-muted-foreground py-16">
                <Package className="h-12 w-12 mx-auto mb-2 opacity-40" />
                لا توجد منتجات
              </div>
            )}
          </div>
        </ScrollArea>
      </div>

      {/* CART PANEL */}
      <div className="lg:col-span-5 xl:col-span-4 flex flex-col gap-2 min-h-0">
        {/* Customer */}
        <Card className="p-3 shadow-sm" ref={customerRef as any}>
          <div className="relative">
            <User className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="اسم العميل (اختر أو اكتب جديد)"
              value={customer}
              onChange={(e) => { setCustomer(e.target.value); setShowCustomerList(true); }}
              onFocus={() => setShowCustomerList(true)}
              className="pr-10 pl-9 h-10"
            />
            <ChevronDown className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            {showCustomerList && filteredCustomers.length > 0 && (
              <div className="absolute z-30 right-0 left-0 top-full mt-1 bg-popover border rounded-lg shadow-xl max-h-60 overflow-auto">
                {filteredCustomers.map((c) => (
                  <button
                    key={c.name}
                    onClick={() => { setCustomer(c.name); setCustomerPhone(c.phone || ""); setShowCustomerList(false); }}
                    className="w-full text-right px-3 py-2 hover:bg-accent hover:text-accent-foreground text-sm border-b last:border-b-0 flex justify-between items-center"
                  >
                    <span className="text-xs text-muted-foreground">{c.phone}</span>
                    <span className="font-medium">{c.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <Input
            placeholder="رقم الهاتف (اختياري)"
            value={customerPhone}
            onChange={(e) => setCustomerPhone(e.target.value)}
            className="h-9 mt-2 text-sm"
          />
        </Card>

        {/* Cart items */}
        <Card className="flex-1 flex flex-col p-0 overflow-hidden shadow-sm min-h-0">
          <div className="flex items-center justify-between gap-2 p-3 border-b bg-secondary/30">
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-5 w-5 text-primary" />
              <h2 className="font-bold">السلة</h2>
              <Badge variant="secondary">{cart.length}</Badge>
            </div>
            {cart.length > 0 && (
              <Button size="sm" variant="ghost" className="text-destructive h-7" onClick={() => setCart([])}>
                <Trash2 className="h-3.5 w-3.5 ml-1" /> مسح
              </Button>
            )}
          </div>
          <ScrollArea className="flex-1">
            {cart.length === 0 && (
              <div className="text-center text-muted-foreground py-12 px-4">
                <ShoppingCart className="h-10 w-10 mx-auto mb-2 opacity-30" />
                <div className="text-sm">اضغط على المنتجات لإضافتها</div>
              </div>
            )}
            <div className="p-2 space-y-1.5">
              {cart.map((x) => (
                <div key={x.cartKey} className="flex items-center gap-2 border rounded-lg p-2 bg-background hover:border-primary/40 transition-colors">
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate text-sm">
                      {x.name}
                      {x.unitLabel && <span className="text-[10px] text-muted-foreground font-normal"> ({x.unitLabel})</span>}
                    </div>
                    <div className="text-xs text-muted-foreground">{fmt(x.price, currency)} / {x.unit || "قطعة"} × {x.qty} {x.unit || "قطعة"}</div>
                  </div>
                  <div className="flex items-center gap-1 bg-secondary/50 rounded-md p-0.5">
                    <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => updateQty(x.cartKey, -1)}>
                      <Minus className="h-3 w-3" />
                    </Button>
                    <input
                      value={x.qty}
                      onChange={(e) => setQty(x.cartKey, Number(e.target.value) || x.step)}
                      inputMode="decimal" className="w-14 text-center bg-transparent text-sm font-bold focus:outline-none"
                    />
                    <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => updateQty(x.cartKey, 1)}>
                      <Plus className="h-3 w-3" />
                    </Button>
                  </div>
                  <div className="w-20 text-left font-bold text-sm">{fmt(x.price * x.qty, currency)}</div>
                  <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive shrink-0" onClick={() => setCart((c) => c.filter((y) => y.cartKey !== x.cartKey))}>
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </ScrollArea>
        </Card>

        {/* Totals & Payment */}
        <Card className="p-3 shadow-md space-y-2 border-2">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">الإجمالي الفرعي</span>
            <span className="font-medium">{fmt(subtotal, currency)}</span>
          </div>
          <div className="flex justify-between items-center text-sm">
            <span className="text-muted-foreground flex items-center gap-1"><Percent className="h-3 w-3" /> الخصم</span>
            <Input type="number" value={discount} onChange={(e) => setDiscount(Number(e.target.value) || 0)} className="w-24 h-7 text-sm text-left" />
          </div>
          {taxRate > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">الضريبة ({taxRate}%)</span>
              <span>{fmt(tax, currency)}</span>
            </div>
          )}
          <div className="flex justify-between text-2xl font-bold pt-2 border-t">
            <span>الإجمالي</span>
            <span className="text-primary">{fmt(total, currency)}</span>
          </div>

          {/* Payment methods */}
          <div className="grid grid-cols-5 gap-1 pt-2">
            {([
              ["cash", "نقدي", Banknote],
              ["card", "بطاقة", CreditCard],
              ["transfer", "تحويل", ArrowLeftRight],
              ["installment", "تقسيط", Calendar],
              ["debt", "مديونية", Wallet],
            ] as const).map(([v, l, Icon]) => (
              <Button
                key={v}
                type="button"
                size="sm"
                variant={paymentMethod === v ? "default" : "outline"}
                onClick={() => setPaymentMethod(v)}
                className="flex-col h-auto py-2 gap-1 text-xs"
              >
                <Icon className="h-4 w-4" />
                {l}
              </Button>
            ))}
          </div>

          {/* Installment fields */}
          {isInstallment && (
            <div className="bg-accent/10 border border-accent/30 rounded-lg p-2 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">عدد الشهور</Label>
                <Input
                  type="number"
                  min={1}
                  value={installmentMonths}
                  onChange={(e) => setInstallmentMonths(Math.max(1, Number(e.target.value) || 1))}
                  className="w-20 h-8 text-sm text-center"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">المقدم</Label>
                <Input
                  type="number"
                  value={paid}
                  onChange={(e) => setPaid(Number(e.target.value) || 0)}
                  className="w-28 h-8 text-sm text-left"
                />
              </div>
              <div className="flex justify-between font-bold text-sm bg-card rounded p-2">
                <span>القسط الشهري</span>
                <span className="text-accent">{fmt(monthlyAmount, currency)}</span>
              </div>
            </div>
          )}

          {!isInstallment && !isDebt && (
            <>
              <div className="flex justify-between items-center text-sm">
                <span>المدفوع</span>
                <Input type="number" value={paid} onChange={(e) => setPaid(Number(e.target.value) || 0)} className="w-28 h-8 text-sm text-left" />
              </div>
              <div className="flex justify-between font-semibold text-success text-sm">
                <span>الباقي للعميل</span>
                <span>{fmt(change, currency)}</span>
              </div>
            </>
          )}

          {/* DEBT SECTION */}
          {isDebt && (
            <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg p-3 space-y-2">
              <div className="flex items-center gap-2 text-red-600 font-bold text-sm">
                <AlertCircle className="h-4 w-4" /> مديونية
              </div>
              <div className="text-xs text-muted-foreground">العميل سيدفع جزء من المبلغ والباقي مديونية</div>
              <div className="flex items-center justify-between gap-2">
                <Label className="text-sm font-semibold">دفع الآن</Label>
                <Input
                  type="number"
                  min={0}
                  max={total}
                  value={debtPaid}
                  onChange={(e) => { const v = Math.min(total, Math.max(0, Number(e.target.value)||0)); setDebtPaid(v); setPaid(v); }}
                  className="w-28 h-9 text-sm text-left font-bold"
                  placeholder="0"
                />
              </div>
              {/* Quick buttons */}
              <div className="grid grid-cols-4 gap-1">
                {[0, 25, 50, 75].map(pct => (
                  <Button key={pct} type="button" size="sm" variant="outline" className="text-xs h-7"
                    onClick={() => { const v = Math.round(total * pct / 100); setDebtPaid(v); setPaid(v); }}>
                    {pct === 0 ? "صفر" : pct + "%"}
                  </Button>
                ))}
              </div>
              <div className="flex justify-between font-bold text-base bg-white dark:bg-card rounded-lg p-2 border">
                <span className="text-red-600">الباقي على العميل</span>
                <span className="text-red-600">{fmt(Math.max(0, total - debtPaid), currency)}</span>
              </div>
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>المدفوع</span>
                <span className="text-green-600 font-semibold">{fmt(debtPaid, currency)}</span>
              </div>
              {!customer && (
                <div className="text-xs text-amber-600 bg-amber-50 dark:bg-amber-950/30 rounded p-1.5 border border-amber-200">
                  ⚠️ اكتب اسم العميل لتسجيل المديونية
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button variant="outline" onClick={() => checkout(false)} disabled={cart.length === 0}>حفظ</Button>
            <Button onClick={() => checkout(true)} disabled={cart.length === 0} className="shadow-md">
              <Receipt className="h-4 w-4 ml-1" /> حفظ وطباعة
            </Button>
          </div>
          <div className="text-[10px] text-center text-muted-foreground">F2: بحث · F4: حفظ وطباعة</div>
        </Card>
      </div>

      {/* اختيار المقاس واللون */}
      <Dialog open={!!variantProduct} onOpenChange={(o) => { if (!o) setVariantProduct(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Shirt className="h-4 w-4 text-primary" /> {variantProduct?.name}</DialogTitle>
          </DialogHeader>
          {variantProduct && (() => {
            const vs: any[] = variantProduct.variants || [];
            const sizes = [...new Set(vs.map((v) => v.size || ""))].filter(Boolean);
            const colors = [...new Set(vs.map((v) => v.color || ""))].filter(Boolean);
            const stockOf = (size: string, color: string) => {
              const m = vs.filter((v) => (!size || (v.size || "") === size) && (!color || (v.color || "") === color));
              return m.reduce((s, v) => s + Number(v.stock || 0), 0);
            };
            const chip = (active: boolean, disabled: boolean) =>
              `rounded-lg border-2 px-3 py-2 text-sm transition-colors ${active ? "border-primary bg-primary/10 font-bold" : "border-border"} ${disabled ? "opacity-40 line-through" : ""}`;
            return (
              <div className="space-y-4">
                {sizes.length > 0 && (
                  <div>
                    <Label className="text-xs">المقاس</Label>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {sizes.map((sz) => (
                        <button key={sz} type="button" onClick={() => setPickSize(sz)}
                          disabled={stockOf(sz, pickColor) <= 0}
                          className={chip(pickSize === sz, stockOf(sz, pickColor) <= 0)}>
                          {sz} <span className="text-[10px] text-muted-foreground">({stockOf(sz, pickColor)})</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {colors.length > 0 && (
                  <div>
                    <Label className="text-xs">اللون</Label>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {colors.map((c) => (
                        <button key={c} type="button" onClick={() => setPickColor(c)}
                          disabled={stockOf(pickSize, c) <= 0}
                          className={chip(pickColor === c, stockOf(pickSize, c) <= 0)}>
                          {c} <span className="text-[10px] text-muted-foreground">({stockOf(pickSize, c)})</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="text-sm font-bold text-primary">{fmt(Number(variantProduct.sell_price), currency)}</div>
              </div>
            );
          })()}
          <DialogFooter>
            <Button variant="outline" onClick={() => setVariantProduct(null)}>إلغاء</Button>
            <Button onClick={confirmVariantAdd}>إضافة للسلة</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
