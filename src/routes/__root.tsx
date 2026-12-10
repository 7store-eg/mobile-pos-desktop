import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Outlet, Link, createRootRouteWithContext, useRouter, useRouterState, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { MobileTabBar } from "@/components/MobileTabBar";
import { EmployeeGate } from "@/components/EmployeeGate";
import { NotificationBell } from "@/components/NotificationBell";
import { SyncStatus } from "@/components/SyncStatus";
import { useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { useAppLock } from "@/hooks/useAppLock";
import { getCurrentEmployee, canAccess, firstAllowedPath } from "@/lib/permissions";
import { Loader2 } from "lucide-react";
import { ActivationScreen, useLicense } from "@/components/LicenseGate";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: RootComponent,
  notFoundComponent: () => (
    <div className="flex min-h-screen items-center justify-center">
      <div className="text-center">
        <h1 className="text-7xl font-bold">404</h1>
        <Link to="/" className="mt-6 inline-flex rounded-md bg-primary px-4 py-2 text-primary-foreground">الرئيسية</Link>
      </div>
    </div>
  ),
});

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <AuthGate />
      <Toaster position="top-center" richColors />
    </QueryClientProvider>
  );
}

function AuthGate() {
  const { unlocked, ready } = useAppLock();
  const lic = useLicense();
  const path = useRouterState({ select: s => s.location.pathname });
  const nav = useNavigate();
  const isLogin = path === "/login";
  const [employee, setEmployee] = useState(() => getCurrentEmployee());
  const [syncTick, setSyncTick] = useState(0);
  useEffect(() => {
    const h = () => setSyncTick(t => t + 1);
    window.addEventListener("pos:synced", h);
    return () => window.removeEventListener("pos:synced", h);
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!unlocked && !isLogin) nav({ to: "/login", replace: true });
    if (unlocked && isLogin) nav({ to: "/", replace: true });
  }, [ready, unlocked, isLogin, nav]);

  // Guard: redirect away from pages the current employee's role can't access.
  useEffect(() => {
    if (!ready || !unlocked || isLogin || !employee) return;
    if (!canAccess(employee.role, path)) nav({ to: firstAllowedPath(employee.role), replace: true });
  }, [ready, unlocked, isLogin, employee, path, nav]);

  if (!lic.state) return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  );
  // VITE_LIC_TEST is only used by local test builds; it is never set in the published build.
  if (lic.state.status !== "ok" && !(import.meta as any).env?.VITE_LIC_TEST) return <ActivationScreen state={lic.state} onDone={(s) => lic.setState(s)} />;

  if (!ready) return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
    </div>
  );

  if (isLogin || !unlocked) return <Outlet />;

  if (!employee) return <EmployeeGate onSelect={() => setEmployee(getCurrentEmployee())} />;

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full bg-background">
        <AppSidebar employee={employee} onSwitchUser={() => setEmployee(null)} />
        <div className="flex-1 flex flex-col min-w-0">
          {/* Phone build: title only, centered, never clipped. The drawer button lives in MobileTabBar. */}
          <header className="h-14 flex items-center border-b bg-card/80 backdrop-blur px-3 no-print sticky top-0 z-10 gap-2 overflow-hidden">
            <div className="shrink-0" data-slot="sync"><SyncStatus /></div>
            <h1 className="min-w-0 flex-1 truncate text-center font-semibold leading-tight text-[13px] min-[360px]:text-sm sm:text-base">
              نظام إدارة المحل
            </h1>
            <div className="flex items-center shrink-0 w-9 justify-center" data-slot="bell">
              <NotificationBell />
            </div>
          </header>
          <main className="flex-1 overflow-auto pb-16 md:pb-0"><Outlet key={syncTick} /></main>
        </div>
        <MobileTabBar />
      </div>
    </SidebarProvider>
  );
}
