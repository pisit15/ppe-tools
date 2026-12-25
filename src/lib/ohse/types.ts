// SHE Data Center (tables ohse_*). Replaces the Superhuman "OHSE DATA CENTER" doc.

export type OhseSectionKind = 'folder' | 'documents' | 'monitoring' | 'licenses' | 'link';
export type OhseDocStatus = 'current' | 'superseded';
export type OhseResult = 'pass' | 'not_pass';

export interface OhseSectionRow {
  id: string;
  company_id: string;
  parent_id: string | null;
  code: string;
  title: string;
  kind: OhseSectionKind;
  employee_visible: boolean;
  link_url: string | null;
  description: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface OhseDocumentRow {
  id: string;
  company_id: string;
  section_id: string;
  doc_no: string | null;
  title: string;
  revision: string | null;
  doc_date: string | null;
  signed_by: string | null;
  agency: string | null;
  expires_on: string | null;
  result: OhseResult | null;
  note: string | null;
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  mime_type: string | null;
  link_url: string | null;
  status: OhseDocStatus;
  superseded_by: string | null;
  employee_visible: boolean | null;
  source: 'manual' | 'superhuman';
  source_ref: string | null;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** Editable fields of a document (API input). */
export type OhseDocumentInput = Partial<Pick<OhseDocumentRow,
  'section_id' | 'doc_no' | 'title' | 'revision' | 'doc_date' | 'signed_by' | 'agency' | 'expires_on'
  | 'result' | 'note' | 'file_path' | 'file_name' | 'file_size' | 'mime_type' | 'link_url'
  | 'employee_visible' | 'sort_order'>>;

export type OhseSectionInput = Partial<Pick<OhseSectionRow,
  'parent_id' | 'code' | 'title' | 'kind' | 'employee_visible' | 'link_url' | 'description' | 'sort_order'>>;

// Monitoring rounds (tables ohse_monitor_plan, ohse_monitor_skips)

/** months = only the months listed in the plan row */
export type OhseMonitorFrequency = 'weekly' | 'monthly' | 'months';
export type OhseSkipReason = 'no_production' | 'postponed' | 'other';

/** One monitoring item of a company's yearly plan. */
export interface OhseMonitorPlanRow {
  id: string;
  company_id: string;
  plan_year: number;
  section_id: string;
  item_key: string;
  title: string;
  frequency: OhseMonitorFrequency;
  months: number[];
  /** Words in the title or file name that send a result to this item; empty = everything else in the section. */
  match_words: string[];
  source_document_id: string | null;
  note: string | null;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** A planned round recorded as not measured (period = YYYY-MM). */
export interface OhseMonitorSkipRow {
  id: string;
  company_id: string;
  plan_id: string;
  period: string;
  reason: OhseSkipReason;
  note: string | null;
  created_by: string | null;
  created_at: string;
}

/** Plan editor input: frequency null = the item is not in the plan. */
export interface OhseMonitorPlanInput {
  item_key: string;
  section_id: string;
  title: string;
  frequency: OhseMonitorFrequency | null;
  months: number[];
}

/** Everything the /ohse page needs, in one request. */
export interface OhseWorkspace {
  company_id: string;
  sections: OhseSectionRow[];
  /** Current and superseded rows; import leftovers without a file are left out. */
  documents: OhseDocumentRow[];
  plan: OhseMonitorPlanRow[];
  skips: OhseMonitorSkipRow[];
  has_access_code: boolean;
  /** Active substances with an SDS in the chemical register; null when the company has no SDS category. */
  sds_count: number | null;
}
