'use client';

export const dynamic = 'force-dynamic';

import { useCompany } from '@/app/inspect/_components/ui';
import { Workspace } from './_components/workspace';

/** SHE Data Center. The rules (search, monitoring rounds, file names) are in src/lib/ohse; the parts of the page in _components. */
export default function OhsePage() {
  const { company } = useCompany();
  return <Workspace key={company} company={company} />;
}
