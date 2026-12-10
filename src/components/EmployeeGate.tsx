import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Users, Store, Plus } from "lucide-react";
import {
  getEmployees, saveEmployee, setCurrentEmployee,
  ROLE_LABELS, ALL_ROLES, type AppRole,
} from "@/lib/permissions";
import { toast } from "sonner";

export function EmployeeGate({ onSelect }: { onSelect: () => void }) {
  const qc = useQueryClient();
  const { data: employees = [] } = useQuery({ queryKey: ["employees"], queryFn: getEmployees, staleTime: 0 });
  const [addMode, setAddMode] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState<AppRole>("cashier");

  const choose = (emp: any) => { setCurrentEmployee(emp); onSelect(); };

  const addAndChoose = async () => {
    if (!name.trim()) { toast.error("اكتب الاسم"); return; }
    const row = await saveEmployee({ name: name.trim(), role });
    qc.invalidateQueries({ queryKey: ["employees"] });
    choose(row);
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-gradient-primary p-4">
      <Card className="w-full max-w-sm p-8 shadow-elevated">
        <div className="flex flex-col items-center gap-3 mb-6">
          <div className="bg-gradient-primary text-primary-foreground rounded-2xl p-4">
            <Users className="h-8 w-8" />
          </div>
          <h1 className="text-xl font-bold">من المستخدم؟</h1>
          <p className="text-sm text-muted-foreground text-center">اختر اسمك عشان نسجل العمليات باسمك ونظبطلك الصلاحيات المناسبة</p>
        </div>

        {!addMode && employees.length > 0 && (
          <div className="space-y-2 mb-4">
            {employees.map((e: any) => (
              <button key={e.id} onClick={() => choose(e)}
                className="w-full flex items-center justify-between p-3 rounded-lg border hover:bg-muted transition-colors text-right">
                <span className="font-medium">{e.name}</span>
                <span className="text-xs text-muted-foreground">{ROLE_LABELS[e.role as AppRole]}</span>
              </button>
            ))}
          </div>
        )}

        {addMode || employees.length === 0 ? (
          <div className="space-y-3">
            <Input placeholder="اسمك" value={name} onChange={e => setName(e.target.value)} autoFocus />
            <Select value={role} onValueChange={v => setRole(v as AppRole)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {ALL_ROLES.map(r => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button className="w-full" onClick={addAndChoose}><Store className="h-4 w-4 ml-1" /> دخول</Button>
            {employees.length > 0 && (
              <Button variant="ghost" className="w-full" onClick={() => setAddMode(false)}>رجوع لقائمة المستخدمين</Button>
            )}
          </div>
        ) : (
          <Button variant="outline" className="w-full" onClick={() => setAddMode(true)}>
            <Plus className="h-4 w-4 ml-1" /> مستخدم جديد
          </Button>
        )}
      </Card>
    </div>
  );
}
