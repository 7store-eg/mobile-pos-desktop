import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { getAuditLog, ACTION_LABELS, ENTITY_LABELS, type AuditAction, type AuditEntity } from "@/lib/auditLog";
import { History, Search, User, CalendarDays, ShieldCheck } from "lucide-react";

export const Route = createFileRoute("/audit-log")({ component: AuditLogPage });

const actionColors: Record<string, string> = {
  create: "bg-green-100 text-green-700",
  update: "bg-blue-100 text-blue-700",
  delete: "bg-red-100 text-red-700",
  cancel: "bg-orange-100 text-orange-700",
  payment: "bg-purple-100 text-purple-700",
  return: "bg-amber-100 text-amber-700",
};

function AuditLogPage() {
  const { data: logs = [] } = useQuery({ queryKey: ["audit_log"], queryFn: getAuditLog, staleTime: 0 });
  const [search, setSearch] = useState("");
  const [entityFilter, setEntityFilter] = useState<string>("all");
  const [actionFilter, setActionFilter] = useState<string>("all");

  const filtered = useMemo(() => {
    let list = logs;
    if (entityFilter !== "all") list = list.filter((l: any) => l.entity === entityFilter);
    if (actionFilter !== "all") list = list.filter((l: any) => l.action === actionFilter);
    const q = search.trim().toLowerCase();
    if (q) list = list.filter((l: any) =>
      l.summary?.toLowerCase().includes(q) ||
      l.user_name?.toLowerCase().includes(q)
    );
    return list;
  }, [logs, entityFilter, actionFilter, search]);

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <History className="text-primary h-6 w-6" /> سجل مراجعة العمليات <Badge>{logs.length}</Badge>
        </h1>
        <Badge variant="outline" className="flex items-center gap-1 text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5" /> سجل غير قابل للحذف
        </Badge>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        <div className="relative md:col-span-1">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input className="pr-9" placeholder="ابحث بالمستخدم أو الوصف..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <Select value={entityFilter} onValueChange={setEntityFilter}>
          <SelectTrigger><SelectValue placeholder="كل الأقسام" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">كل الأقسام</SelectItem>
            {Object.entries(ENTITY_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={actionFilter} onValueChange={setActionFilter}>
          <SelectTrigger><SelectValue placeholder="كل العمليات" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">كل العمليات</SelectItem>
            {Object.entries(ACTION_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        {filtered.length === 0 && <Card className="p-12 text-center text-muted-foreground">لا توجد عمليات مسجلة</Card>}
        {filtered.map((log: any) => (
          <Card key={log.id} className="p-3 flex items-start gap-3">
            <Badge className={`shrink-0 ${actionColors[log.action] || "bg-muted"}`}>
              {ACTION_LABELS[log.action as AuditAction] || log.action}
            </Badge>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{log.summary}</div>
              <div className="text-xs text-muted-foreground flex flex-wrap gap-3 mt-1">
                <span className="flex items-center gap-1"><User className="h-3 w-3" />{log.user_name}</span>
                <span className="flex items-center gap-1">
                  <CalendarDays className="h-3 w-3" />
                  {new Date(log.created_at).toLocaleDateString("ar-EG-u-nu-latn", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </span>
                <span className="text-primary">{ENTITY_LABELS[log.entity as AuditEntity] || log.entity}</span>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
