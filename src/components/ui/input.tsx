import * as React from "react";

import { cn } from "@/lib/utils";
import { toLatin } from "@/lib/format";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, onChange, inputMode, ...props }, ref) => {
    // type=number is rendered as text + decimal keypad so Latin digits are never rejected
    // and pasted Arabic-Indic digits are converted to 0-9 before the app parses them.
    const numeric = type === "number";
    const handle = (e: React.ChangeEvent<HTMLInputElement>) => {
      let v = e.target.value;
      let n = toLatin(v);
      if (numeric) n = n.replace(/[٫,]/g, ".").replace(/[^0-9.\-]/g, "");
      if (n !== v) e.target.value = n;
      onChange?.(e);
    };
    return (
      <input
        type={numeric ? "text" : type}
        inputMode={inputMode ?? (numeric ? "decimal" : type === "tel" ? "tel" : undefined)}
        onChange={handle}
        className={cn(
          "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
