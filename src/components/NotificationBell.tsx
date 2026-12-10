import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Bell, PackageX, AlertCircle, Truck } from "lucide-react";
import { getProducts, getInvoices, getPurchases } from "@/lib/offlineDb";

export function NotificationBell() {
  const nav = useNavigate();
  const { data: products = [] } = useQuery({ queryKey: ["products"], queryFn: getProducts, staleTime: 0 });
  const { data: invoices = [] } = useQuery({ queryKey: ["invoices"], queryFn: getInvoices, staleTime: 0 });
  const { data: purchases = [] } = useQuery({ queryKey: ["purchases"], queryFn: getPurchases, staleTime: 0 });

  const lowStock = useMemo(
    () => products.filter((p: any) => !p.deleted_at && Number(p.stock) <= Number(p.min_stock)),
    [products],
  );
  const overdueInvoices = useMemo(() => {
    const today = new Date();
    return invoices.filter((i: any) =>
      !i.deleted_at && i.due_date && new Date(i.due_date) < today &&
      Math.max(0, Number(i.total) - Number(i.paid)) > 0,
    );
  }, [invoices]);
  const supplierDebt = useMemo(
    () => purchases.filter((p: any) => !p.deleted_at && Math.max(0, Number(p.total) - Number(p.paid)) > 0),
    [purchases],
  );

  const total = lowStock.length + overdueInvoices.length + supplierDebt.length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative">
          <Bell className="h-5 w-5" />
          {total > 0 && (
            <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold rounded-full h-4 w-4 flex items-center justify-center">
              {total > 9 ? "9+" : total}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0 max-h-96 overflow-y-auto">
        <div className="p-3 border-b font-semibold text-sm">الإشعارات</div>
        {total === 0 && <div className="p-6 text-center text-sm text-muted-foreground">لا توجد إشعارات جديدة 🎉</div>}

        {lowStock.length > 0 && (
          <div className="p-2">
            <div className="text-xs font-semibold text-orange-600 px-2 py-1 flex items-center gap-1">
              <PackageX className="h-3.5 w-3.5" /> نقص مخزون ({lowStock.length})
            </div>
            {lowStock.slice(0, 5).map((p: any) => (
              <button key={p.id} onClick={() => nav({ to: "/products" })}
                className="w-full text-right px-2 py-1.5 text-sm hover:bg-muted rounded-md flex justify-between">
                <span className="truncate">{p.name}</span><span className="text-muted-foreground shrink-0">{p.stock} متبقي</span>
              </button>
            ))}
          </div>
        )}

        {overdueInvoices.length > 0 && (
          <div className="p-2 border-t">
            <div className="text-xs font-semibold text-red-600 px-2 py-1 flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5" /> فواتير/أقساط متأخرة ({overdueInvoices.length})
            </div>
            {overdueInvoices.slice(0, 5).map((i: any) => (
              <button key={i.id} onClick={() => nav({ to: "/installments" })}
                className="w-full text-right px-2 py-1.5 text-sm hover:bg-muted rounded-md flex justify-between">
                <span className="truncate">{i.customer_name || `فاتورة #${i.invoice_number}`}</span>
                <span className="text-muted-foreground shrink-0">#{i.invoice_number}</span>
              </button>
            ))}
          </div>
        )}

        {supplierDebt.length > 0 && (
          <div className="p-2 border-t">
            <div className="text-xs font-semibold text-purple-600 px-2 py-1 flex items-center gap-1">
              <Truck className="h-3.5 w-3.5" /> مستحقات للموردين ({supplierDebt.length})
            </div>
            {supplierDebt.slice(0, 5).map((p: any) => (
              <button key={p.id} onClick={() => nav({ to: "/suppliers" })}
                className="w-full text-right px-2 py-1.5 text-sm hover:bg-muted rounded-md flex justify-between">
                <span className="truncate">{p.supplier_name}</span>
                <span className="text-muted-foreground shrink-0">فاتورة #{p.purchase_number}</span>
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
