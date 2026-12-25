'use client';
export const dynamic = 'force-dynamic';

import { useCompanyScope } from '@/lib/chemical/useCompanyScope';
import { RegisterView } from './components/register/RegisterView';

export default function ChemicalRegisterPage() {
  const scope = useCompanyScope();
  return <RegisterView key={scope.companyId} scope={scope} />;
}
