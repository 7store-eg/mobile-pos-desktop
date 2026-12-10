import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Cloud, RefreshCw } from "lucide-react";
import { useOfflineSync } from "@/hooks/useOfflineSync";
import { usePwa } from "@/hooks/usePwa";

export function SyncStatus() {
  const { pending, syncing, runSync } = useOfflineSync();
  const { online } = usePwa();

  if (!pending && online) return null;

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={!online || syncing}
      onClick={() => runSync(false)}
      className="gap-1"
      title={online ? "مزامنة البيانات" : "سيتم المزامنة عند رجوع الإنترنت"}
    >
      {syncing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
      <span className="hidden sm:inline">{online ? "مزامنة" : "أوفلاين"}</span>
      {pending > 0 && <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">{pending}</Badge>}
    </Button>
  );
}
