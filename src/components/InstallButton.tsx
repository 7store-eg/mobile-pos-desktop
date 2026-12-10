import { Button } from "@/components/ui/button";
import { Download, WifiOff } from "lucide-react";
import { usePwa } from "@/hooks/usePwa";

export function InstallButton() {
  const { canInstall, install, online } = usePwa();
  return (
    <div className="flex items-center gap-2">
      {!online && (
        <span className="flex items-center gap-1 text-xs text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-2 py-1 rounded-md">
          <WifiOff className="h-3 w-3" /> غير متصل
        </span>
      )}
      {canInstall && (
        <Button size="sm" onClick={install} variant="outline" className="gap-1">
          <Download className="h-4 w-4" /> تثبيت التطبيق
        </Button>
      )}
    </div>
  );
}
