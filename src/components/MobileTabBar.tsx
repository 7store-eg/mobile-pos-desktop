import { useLocation, useNavigate } from "@tanstack/react-router";
import { Home, Wrench, ArrowLeftRight, Package, Menu } from "lucide-react";
import { useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

const items = [
  { to: "/", label: "الكاشير", icon: Home },
  { to: "/repairs", label: "الصيانة", icon: Wrench },
  { to: "/deals", label: "شراء واستبدال", icon: ArrowLeftRight },
  { to: "/products", label: "المنتجات", icon: Package },
];

/** Bottom bar for the phone build: main screens plus the drawer ("المزيد") under the thumb. */
export function MobileTabBar() {
  const { isMobile, setOpenMobile } = useSidebar();
  const nav = useNavigate();
  const { pathname } = useLocation();
  if (!isMobile) return null;

  const isActive = (to: string) => (to === "/" ? pathname === "/" : pathname.startsWith(to));

  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 no-print border-t bg-card/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
      <div className="flex items-stretch">
        {items.map(({ to, label, icon: Icon }) => {
          const active = isActive(to);
          return (
            <button
              key={to}
              onClick={() => nav({ to })}
              className={cn(
                "relative flex-1 flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] leading-none transition-colors",
                active ? "text-primary font-semibold" : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "absolute top-0 h-0.5 w-8 rounded-full",
                  active ? "bg-primary" : "bg-transparent",
                )}
              />
              <Icon className="h-5 w-5" />
              <span className="truncate max-w-full px-0.5">{label}</span>
            </button>
          );
        })}
        <button
          onClick={() => setOpenMobile(true)}
          className="relative flex-1 flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] leading-none text-muted-foreground"
        >
          <Menu className="h-5 w-5" />
          <span>المزيد</span>
        </button>
      </div>
    </nav>
  );
}
