import { useCallback, useEffect, useState } from 'react';

/** Names for views that list every company together. Undefined when one company is shown, so no label is needed. */
export function useCompanyNames(enabled: boolean): ((companyId: string) => string) | undefined {
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    fetch('/api/companies')
      .then(response => response.json())
      .then((list: unknown) => {
        if (!active || !Array.isArray(list)) return;
        const companies = list as { company_id: string; company_name: string }[];
        setNames(Object.fromEntries(companies.map(company => [company.company_id, company.company_name])));
      })
      .catch(() => { /* the company code is shown instead */ });
    return () => { active = false; };
  }, [enabled]);

  const nameOf = useCallback((companyId: string) => names[companyId] || companyId.toUpperCase(), [names]);
  return enabled ? nameOf : undefined;
}
