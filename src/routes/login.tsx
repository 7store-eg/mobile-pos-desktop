import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Store, Loader2, Lock, Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { useAppLock } from "@/hooks/useAppLock";

export const Route = createFileRoute("/login")({ component: LoginPage });

function LoginPage() {
  const nav = useNavigate();
  const { unlocked, ready, tryUnlock } = useAppLock();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (ready && unlocked) nav({ to: "/", replace: true });
  }, [unlocked, ready, nav]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const ok = await tryUnlock(pw);
      if (ok) {
        toast.success("تم الدخول");
        nav({ to: "/", replace: true });
      } else {
        toast.error("كلمة السر غير صحيحة");
      }
    } catch {
      toast.error("حصلت مشكلة، جرّب تاني");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-gradient-primary p-4">
      <Card className="w-full max-w-sm p-8 shadow-elevated">
        <div className="flex flex-col items-center gap-3 mb-6">
          <div className="bg-gradient-primary text-primary-foreground rounded-2xl p-4">
            <Store className="h-8 w-8" />
          </div>
          <h1 className="text-2xl font-bold">نظام إدارة المحل</h1>
          <p className="text-sm text-muted-foreground">أدخل كلمة السر للدخول</p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label className="flex items-center gap-1">
              <Lock className="h-3.5 w-3.5" /> كلمة السر
            </Label>
            <div className="relative">
              <Input
                type={show ? "text" : "password"}
                autoFocus
                required
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                placeholder="••••••"
                className="text-center text-lg tracking-widest pl-10"
              />
              <button type="button" onClick={() => setShow(s => !s)}
                className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground p-1">
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <Button type="submit" disabled={busy}
            className="w-full bg-gradient-primary text-primary-foreground hover:opacity-90 h-11">
            {busy && <Loader2 className="h-4 w-4 animate-spin ml-2" />}
            دخول
          </Button>
          <p className="text-xs text-center text-muted-foreground">بيشتغل من غير إنترنت. أول مرة كلمة السر الافتراضية: 123456</p>
        </form>
      </Card>
    </div>
  );
}
