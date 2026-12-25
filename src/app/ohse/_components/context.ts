'use client';

import { createContext, useContext } from 'react';
import type { DocView, OhseModel, SectionNode } from '@/lib/ohse/model';
import type { useView } from './view';

/** What the add dialog starts with. */
export interface AddStart { files?: File[]; section?: SectionNode; replaces?: DocView }
export type DialogState =
  | { kind: 'add'; start: AddStart }
  | { kind: 'section'; section: SectionNode }
  | { kind: 'newSection'; parent: SectionNode | null }
  | { kind: 'order'; parent: SectionNode | null }
  | { kind: 'plan'; year: number }
  | { kind: 'code' };

export interface OhseContextValue extends ReturnType<typeof useView> {
  company: string;
  model: OhseModel;
  phone: boolean;
  recent: string[];
  openDialog: (d: DialogState) => void;
  closeDialog: () => void;
  openDoc: (d: DocView, patch?: Parameters<ReturnType<typeof useView>['go']>[0]) => void;
  closePanel: () => void;
  /** Opens a category, or the system it links to. */
  openSection: (s: SectionNode) => void;
  say: (text: string, undo?: () => void) => void;
  fail: (error: unknown) => void;
  /** Loads the register again without hiding the page. */
  reload: () => Promise<void>;
  setVisible: (s: SectionNode, visible: boolean) => void;
  copyLink: (d: DocView) => void;
}
export const OhseContext = createContext<OhseContextValue | null>(null);
export function useOhse() {
  const value = useContext(OhseContext);
  if (!value) throw new Error('useOhse outside the /ohse workspace');
  return value;
}
