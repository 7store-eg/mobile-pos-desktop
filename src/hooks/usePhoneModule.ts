// The phone-shop module (repairs, trade-in, accessory fields) is optional.
// His shop sells phones, so it ships on by default; a general shop turns it off and gets a
// plain product model with no phone-specific screens. Either answer is this flag, not a rewrite.
import { useQuery } from "@tanstack/react-query";
import { getCachedSettings } from "@/lib/offlineDb";

export const PHONE_ONLY_ROUTES = new Set(["/repairs", "/deals"]);

export function usePhoneModule(): boolean {
  const { data } = useQuery({
    queryKey: ["store_settings"],
    queryFn: getCachedSettings,
    staleTime: 5_000,
  });
  const flag = (data as any)?.phone_module;
  return flag === undefined || flag === null ? true : !!flag;
}
