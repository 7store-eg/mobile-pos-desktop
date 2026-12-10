import { useQuery } from "@tanstack/react-query";
import { getCachedSettings } from "@/lib/offlineDb";

export function useStoreSettings() {
  return useQuery({
    queryKey: ["store_settings"],
    staleTime: 1000 * 60 * 60,
    networkMode: "always",
    queryFn: () => getCachedSettings(),
  });
}
