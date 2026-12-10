import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Settings as SettingsIcon, Save, Lock, LogOut, Smartphone, Download, Upload, RotateCcw, UserCog, Plus, Trash2, Pencil, History } from "lucide-react";
import { toast } from "sonner";
import { PrinterCard } from "@/components/PrinterCard";
import { PairingCard } from "@/components/PairingCard";
import { useStoreSettings } from "@/hooks/useStore";
import { useAppLock } from "@/hooks/useAppLock";
import { useNavigate } from "@tanstack/react-router";
import { usePwa, PWA_DISABLED } from "@/hooks/usePwa";
import { downloadBackup, isOnline, LOCAL_ONLY, resetLocalData, restoreFromFile, updateSettingsOffline } from "@/lib/offlineDb";
import { logAudit } from "@/lib/auditLog";
import { getEmployees, saveEmployee, deleteEmployee, ROLE_LABELS, ALL_ROLES, type AppRole } from "@/lib/permissions";

export const Route = createFileRoute("/settings")({ component: SettingsPage });

function SettingsPage() {
  const { data } = useStoreSettings();
  const qc = useQueryClient();
  const nav = useNavigate();
  const { lock } = useAppLock();
  const { canInstall, install, installed, online } = usePwa();
  const [form, setForm] = useState<any>({});
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (data) setForm(data); }, [data]);

  const { data: employees = [] } = useQuery({ queryKey: ["employees"], queryFn: getEmployees, staleTime: 0 });
  const [empOpen, setEmpOpen] = useState(false);
  const [empEdit, setEmpEdit] = useState<any>(null);
  const [empName, setEmpName] = useState("");
  const [empRole, setEmpRole] = useState<AppRole>("cashier");

  const saveEmp = async () => {
    if (!empName.trim()) { toast.error("اكتب الاسم"); return; }
    const row = await saveEmployee({ name: empName.trim(), role: empRole }, empEdit?.id);
    await logAudit({ entity: "user", entityId: row.id, action: empEdit ? "update" : "create", summary: `${empEdit ? "تعديل" : "إضافة"} مستخدم: ${row.name} (${ROLE_LABELS[row.role]})` });
    qc.invalidateQueries({ queryKey: ["employees"] });
    toast.success(empEdit ? "تم التعديل" : "تمت الإضافة");
    setEmpOpen(false); setEmpEdit(null); setEmpName(""); setEmpRole("cashier");
  };
  const removeEmp = async (emp: any) => {
    if (!confirm(`حذف المستخدم ${emp.name}؟`)) return;
    await deleteEmployee(emp.id);
    await logAudit({ entity: "user", entityId: emp.id, action: "delete", summary: `حذف مستخدم: ${emp.name}` });
    qc.invalidateQueries({ queryKey: ["employees"] });
    toast.success("تم الحذف");
  };

  const doExport = async () => {
    try { await downloadBackup(); await logAudit({ entity: "backup", action: "create", summary: "تنزيل نسخة احتياطية" }); toast.success("تم تنزيل النسخة الاحتياطية"); }
    catch { toast.error("فشل التصدير"); }
  };
  const doImport = async (file: File) => {
    if (!confirm("سيتم استبدال البيانات المحلية الحالية ببيانات الملف. متابعة؟")) return;
    try {
      await restoreFromFile(file);
      await logAudit({ entity: "backup", action: "update", summary: `استرجاع نسخة احتياطية من ملف: ${file.name}` });
      toast.success("تم استرجاع البيانات بنجاح"); qc.invalidateQueries();
    }
    catch (e: any) { toast.error(e?.message || "فشل الاستيراد"); }
  };

  const save = async () => {
    const payload = {
      store_name: form.store_name, phone: form.phone, address: form.address,
      currency: form.currency, tax_rate: Number(form.tax_rate) || 0, footer_note: form.footer_note,
      updated_at: new Date().toISOString(),
    };
    await updateSettingsOffline({ ...form, ...payload });
    toast.success("تم حفظ الإعدادات");
    await logAudit({ entity: "settings", action: "update", summary: "تعديل إعدادات المحل", after: payload });
    qc.invalidateQueries({ queryKey: ["store_settings"] });
  };

  const changePw = async () => {
    if (!pw.current || !pw.next) { toast.error("املأ كل الحقول"); return; }
    if (pw.next.length < 4) { toast.error("كلمة السر قصيرة (4 أحرف على الأقل)"); return; }
    if (pw.next !== pw.confirm) { toast.error("كلمتا السر غير متطابقتين"); return; }
    const cached = localStorage.getItem("pos.cachedPw") || form.app_password || "123456";
    if (cached !== pw.current) { toast.error("كلمة السر الحالية خاطئة"); return; }
    await updateSettingsOffline({ ...form, app_password: pw.next });
    localStorage.setItem("pos.cachedPw", pw.next);
    toast.success("تم تغيير كلمة السر");
    setPw({ current: "", next: "", confirm: "" });
  };

  const resetCounters = async () => {
    if (!confirm("سيتم حذف كل الفواتير والمرتجعات وتصفير الأرقام. هل أنت متأكد؟")) return;
    await resetLocalData();
    await logAudit({ entity: "settings", action: "delete", summary: "تصفير الأرقام وحذف الفواتير والمرتجعات" });
    toast.success("تم تصفير الأرقام");
    qc.invalidateQueries();
  };

  const doLogout = () => { lock(); nav({ to: "/login" }); };

  return (
    <div className="p-4 max-w-2xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold flex items-center gap-2"><SettingsIcon /> إعدادات المحل</h1>

      <PrinterCard />

      <PairingCard storeName={form.store_name || ""} kind="plumbing" />

      <Card className="p-6 space-y-4">
        <h2 className="font-semibold">بيانات المحل</h2>
        <div><Label>اسم المحل</Label><Input value={form.store_name || ""} onChange={(e) => setForm({ ...form, store_name: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-4">
          <div><Label>الهاتف</Label><Input value={form.phone || ""} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
          <div><Label>العملة</Label><Input value={form.currency || ""} onChange={(e) => setForm({ ...form, currency: e.target.value })} /></div>
        </div>
        <div><Label>العنوان</Label><Input value={form.address || ""} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
        <div><Label>نسبة الضريبة (%)</Label><Input type="number" value={form.tax_rate || 0} onChange={(e) => setForm({ ...form, tax_rate: e.target.value })} /></div>
        <div><Label>ملاحظة أسفل الفاتورة</Label><Textarea value={form.footer_note || ""} onChange={(e) => setForm({ ...form, footer_note: e.target.value })} /></div>
        <Button onClick={save} className="w-full"><Save className="h-4 w-4 ml-1" /> حفظ الإعدادات</Button>
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className="font-semibold flex items-center gap-2"><Lock className="h-4 w-4" /> تغيير كلمة السر</h2>
        <div><Label>كلمة السر الحالية</Label><Input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-4">
          <div><Label>كلمة السر الجديدة</Label><Input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></div>
          <div><Label>تأكيد كلمة السر</Label><Input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></div>
        </div>
        <Button onClick={changePw} variant="secondary" className="w-full">تغيير كلمة السر</Button>
      </Card>

      <Card className="p-6 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><UserCog className="h-4 w-4" /> المستخدمون والصلاحيات</h2>
        <p className="text-xs text-muted-foreground">
          كل مستخدم بيختار اسمه بعد الدخول بكلمة السر، وبيشوف بس الأقسام المسموح له بيها حسب دوره. ملحوظة: ده تصنيف على مستوى الواجهة لتسهيل الاستخدام مش حماية قوية بمعنى تسجيل دخول منفصل لكل شخص.
        </p>
        <div className="space-y-2">
          {employees.length === 0 && <div className="text-sm text-muted-foreground text-center py-3">لا يوجد مستخدمون بعد</div>}
          {employees.map((e: any) => (
            <div key={e.id} className="flex items-center justify-between p-2.5 rounded-lg border">
              <div>
                <div className="font-medium text-sm">{e.name}</div>
                <Badge variant="outline" className="text-[10px] mt-0.5">{ROLE_LABELS[e.role as AppRole]}</Badge>
              </div>
              <div className="flex gap-1">
                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => { setEmpEdit(e); setEmpName(e.name); setEmpRole(e.role); setEmpOpen(true); }}><Pencil className="h-3.5 w-3.5" /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => removeEmp(e)}><Trash2 className="h-3.5 w-3.5" /></Button>
              </div>
            </div>
          ))}
        </div>
        {empOpen ? (
          <div className="space-y-2 border rounded-lg p-3 bg-muted/30">
            <Input placeholder="الاسم" value={empName} onChange={e => setEmpName(e.target.value)} />
            <Select value={empRole} onValueChange={v => setEmpRole(v as AppRole)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{ALL_ROLES.map(r => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}</SelectContent>
            </Select>
            <div className="flex gap-2">
              <Button size="sm" onClick={saveEmp} className="flex-1">{empEdit ? "حفظ" : "إضافة"}</Button>
              <Button size="sm" variant="outline" onClick={() => { setEmpOpen(false); setEmpEdit(null); setEmpName(""); }}>إلغاء</Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" className="w-full" onClick={() => setEmpOpen(true)}><Plus className="h-4 w-4 ml-1" /> إضافة مستخدم</Button>
        )}
        <Button variant="ghost" className="w-full" onClick={() => nav({ to: "/audit-log" })}>
          <History className="h-4 w-4 ml-1" /> عرض سجل مراجعة العمليات
        </Button>
      </Card>

      <Card className="p-6 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><Download className="h-4 w-4" /> النسخ الاحتياطي والاسترجاع</h2>
        <p className="text-xs text-muted-foreground">
          نزّل ملف يحتوي على كل المنتجات والفواتير والمرتجعات والإعدادات لاستخدامه على جهاز آخر أو لاسترجاعه لاحقاً. يعمل بدون إنترنت.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={doExport} variant="secondary"><Download className="h-4 w-4 ml-1" /> تنزيل نسخة احتياطية</Button>
          <Button onClick={() => fileRef.current?.click()} variant="outline"><Upload className="h-4 w-4 ml-1" /> استيراد من ملف</Button>
        </div>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = ""; }} />
      </Card>

      <Card className="p-6 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><Smartphone className="h-4 w-4" /> التطبيق</h2>
        <div className="text-sm text-muted-foreground">
          الحالة: {online ? "متصل بالإنترنت" : "غير متصل"} • {installed ? "مثبّت كتطبيق" : "متصفح"}
        </div>
        {PWA_DISABLED && (
          <div className="text-xs text-amber-600 bg-amber-50 dark:bg-amber-950/40 p-2 rounded">
            ميزة التثبيت تظهر فقط في الموقع المنشور (ليس داخل معاينة Lovable).
          </div>
        )}
        {canInstall && (
          <Button onClick={install} className="w-full">تثبيت التطبيق على الجهاز</Button>
        )}
        <Button onClick={resetCounters} variant="outline" className="w-full text-destructive border-destructive/40">
          <RotateCcw className="h-4 w-4 ml-1" /> تصفير التحليلات (حذف كل الفواتير والمرتجعات)
        </Button>
        <Button onClick={doLogout} variant="destructive" className="w-full">
          <LogOut className="h-4 w-4 ml-1" /> تسجيل خروج
        </Button>
      </Card>
    </div>
  );
}
