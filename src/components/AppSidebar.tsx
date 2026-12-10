import { useEffect, useState } from "react";
import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarHeader, SidebarFooter,
} from "@/components/ui/sidebar";
import { ArrowLeftRight, Wrench, ShoppingCart, Package, ReceiptText, Undo2, BarChart3, Settings, Store, LayoutDashboard, LogOut, Users, Warehouse, Truck, History, UserCog, PackageX, CalendarClock, ChevronDown, Boxes, ShoppingBag } from "lucide-react";
import { useStoreSettings } from "@/hooks/useStore";
import { useAppLock } from "@/hooks/useAppLock";
import { Button } from "@/components/ui/button";
import { canAccess, ROLE_LABELS, type AppRole, type Employee } from "@/lib/permissions";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type NavItem = { title: string; url: string; icon: any };
type NavSection = { key: string; title: string; icon: any; items: NavItem[] };

// Always visible at the top, never hidden inside a group.
const topItems: NavItem[] = [
  { title: "لوحة التحكم", url: "/dashboard", icon: LayoutDashboard },
  { title: "الكاشير", url: "/", icon: ShoppingCart },
  { title: "الصيانة", url: "/repairs", icon: Wrench },
  { title: "الشراء والاستبدال", url: "/deals", icon: ArrowLeftRight },
];

// Folded groups: collapsed by default so the whole drawer fits on one screen.
const sections: NavSection[] = [
  {
    key: "stock", title: "المخزون والأصناف", icon: Boxes,
    items: [
      { title: "المنتجات", url: "/products", icon: Package },
      { title: "المخزن", url: "/inventory", icon: Warehouse },
      { title: "المنتجات التالفة", url: "/damaged-goods", icon: PackageX },
      { title: "الموردون", url: "/suppliers", icon: Truck },
    ],
  },
  {
    key: "sales", title: "المبيعات", icon: ShoppingBag,
    items: [
      { title: "الفواتير", url: "/invoices", icon: ReceiptText },
      { title: "الأقساط", url: "/installments", icon: CalendarClock },
      { title: "المرتجعات", url: "/returns", icon: Undo2 },
    ],
  },
];

const restItems: NavItem[] = [
  { title: "العملاء", url: "/customers", icon: Users },
  { title: "التقارير", url: "/reports", icon: BarChart3 },
  { title: "سجل العمليات", url: "/audit-log", icon: History },
  { title: "الإعدادات", url: "/settings", icon: Settings },
];

const OPEN_KEY = "pos.nav.sections";

function readOpen(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(OPEN_KEY) || "{}") || {}; } catch { return {}; }
}
function writeOpen(v: Record<string, boolean>) {
  try { localStorage.setItem(OPEN_KEY, JSON.stringify(v)); } catch {}
}

export function AppSidebar({ employee, onSwitchUser }: { employee?: Employee | null; onSwitchUser?: () => void }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const nav = useNavigate();
  const { data: store } = useStoreSettings();
  const { lock } = useAppLock();
  const logout = () => { lock(); nav({ to: "/login" }); };
  const role = employee?.role as AppRole;
  const allowed = (i: NavItem) => canAccess(role, i.url);

  // Kept in localStorage so a group that is open stays open after the app reopens.
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(readOpen);

  // Whatever page you are on, its group is open when you land there.
  useEffect(() => {
    const hit = sections.find((s) => s.items.some((i) => i.url === path));
    if (!hit) return;
    setOpenSections((prev) => {
      if (prev[hit.key]) return prev;
      const next = { ...prev, [hit.key]: true };
      writeOpen(next);
      return next;
    });
  }, [path]);

  const toggle = (key: string) => {
    setOpenSections((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      writeOpen(next);
      return next;
    });
  };

  const isActive = (url: string) => path === url || (url === "/invoices" && path.startsWith("/invoices"));

  const renderItem = (item: NavItem) => (
    <SidebarMenuItem key={item.url}>
      <SidebarMenuButton asChild isActive={isActive(item.url)} className="h-10">
        <Link to={item.url} className="flex items-center gap-3">
          <item.icon className="h-4 w-4" />
          <span>{item.title}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );

  const topVisible = topItems.filter(allowed);
  const restVisible = restItems.filter(allowed);

  return (
    <Sidebar collapsible="icon" side="right">
      <SidebarHeader className="p-4 border-b border-sidebar-border">
        <div className="flex items-center gap-3 text-sidebar-foreground">
          <div className="bg-sidebar-primary text-sidebar-primary-foreground rounded-xl p-2.5 shadow-elevated shrink-0">
            <Store className="h-5 w-5" />
          </div>
          <div className="min-w-0 group-data-[collapsible=icon]:hidden">
            <div className="font-bold truncate">{store?.store_name || "المحل"}</div>
            <div className="text-xs text-sidebar-foreground/60 truncate">إدارة احترافية</div>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent className="overscroll-contain">
        {employee && (
          <div className="px-3 pt-3 group-data-[collapsible=icon]:hidden">
            <button onClick={onSwitchUser}
              className="w-full flex items-center gap-2 p-2 rounded-lg bg-sidebar-accent/50 hover:bg-sidebar-accent text-sidebar-foreground text-right transition-colors">
              <UserCog className="h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium truncate">{employee.name}</div>
                <Badge variant="outline" className="text-[10px] px-1.5 py-0">{ROLE_LABELS[employee.role]}</Badge>
              </div>
            </button>
          </div>
        )}
        <SidebarGroup>
          <SidebarGroupLabel>القائمة الرئيسية</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>{topVisible.map(renderItem)}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {sections.map((sec) => {
          const items = sec.items.filter(allowed);
          if (!items.length) return null;
          const open = !!openSections[sec.key];
          return (
            <SidebarGroup key={sec.key} className="py-0">
              <button
                type="button"
                onClick={() => toggle(sec.key)}
                aria-expanded={open}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-xs font-semibold text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground transition-colors group-data-[collapsible=icon]:hidden"
              >
                <span className="flex items-center gap-2">
                  <sec.icon className="h-3.5 w-3.5" />
                  {sec.title}
                </span>
                <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
              </button>
              <SidebarGroupContent className={cn(!open && "hidden group-data-[collapsible=icon]:block")}>
                <SidebarMenu>{items.map(renderItem)}</SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })}

        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>{restVisible.map(renderItem)}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-sidebar-border">
        <Button onClick={logout} variant="ghost" size="sm" className="w-full justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground group-data-[collapsible=icon]:hidden">
          <LogOut className="h-4 w-4" /> تسجيل خروج
        </Button>
        <Button onClick={logout} variant="ghost" size="icon" className="hidden group-data-[collapsible=icon]:flex text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
          <LogOut className="h-4 w-4" />
        </Button>
      </SidebarFooter>
    </Sidebar>
  );
}
