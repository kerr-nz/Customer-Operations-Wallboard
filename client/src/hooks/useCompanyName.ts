import { useQuery } from "@tanstack/react-query";

interface CompanyBranding {
  companyName: string;
  logoUrl: string | null;
}

const DEFAULT_BRANDING: CompanyBranding = { companyName: "Your Company Name", logoUrl: null };

// Shared query key so the admin settings page can refresh every top bar after
// the company name or logo changes.
export const COMPANY_BRANDING_QUERY_KEY = ["/api/public/settings"] as const;

export function useCompanyName(): CompanyBranding {
  const { data } = useQuery<CompanyBranding>({
    queryKey: COMPANY_BRANDING_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch("/api/public/settings");
      if (!res.ok) throw new Error(`${res.status}: ${res.statusText}`);
      const json = await res.json();
      return {
        companyName: json?.companyName || DEFAULT_BRANDING.companyName,
        logoUrl: json?.logoUrl || null,
      };
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
  return data ?? DEFAULT_BRANDING;
}
