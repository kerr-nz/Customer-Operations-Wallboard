import { useQuery } from "@tanstack/react-query";

/**
 * The customer's Enlighten base address (not secret), or null when the admin
 * has cleared the setting. Shares the cached customer info query.
 */
export function useEnlightenUrl(customerId: string): string | null {
  const { data } = useQuery<{ enlightenUrl?: string | null }>({
    queryKey: [`/api/customers/${customerId}`],
    staleTime: 60_000,
  });
  return typeof data?.enlightenUrl === "string" && data.enlightenUrl ? data.enlightenUrl : null;
}
