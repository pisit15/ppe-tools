import type { NextRequest } from 'next/server';
import { AccessError, requireModuleActor, type ToolsActor } from '@/lib/toolsSession';
import { CENTRAL, LEARN_MODULE } from './constants';

/** A shared company login (username equals the company id) is not a person, so it cannot learn or make courses. */
export function isSharedLogin(actor: Pick<ToolsActor, 'accountTable' | 'username' | 'companyId'>) {
  return actor.accountTable === 'company_users' && actor.username.trim().toLowerCase() === actor.companyId.trim().toLowerCase();
}

/**
 * Course makers and result viewers: Tools admins, personal SHE accounts in tools_users and personal
 * company_users accounts (same rule as the Visitor approvers). Accounts limited by allowed_modules must list 'learn'.
 */
export function isLearnManager(actor: ToolsActor) {
  if (actor.isAdmin) return true;
  if (actor.accountTable === 'tools_users') return true;
  return actor.accountTable === 'company_users' && !isSharedLogin(actor);
}

/** Anyone signed in with a personal account that may use the module. */
export async function requireLearner(request: NextRequest): Promise<ToolsActor> {
  const actor = await requireModuleActor(request, LEARN_MODULE, 'E-Learning');
  if (isSharedLogin(actor)) throw new AccessError('บัญชีกลางของบริษัทใช้เรียนไม่ได้ เพราะระบบต้องรู้ว่าใครเป็นผู้เรียน กรุณาเข้าสู่ระบบด้วยบัญชีส่วนตัว');
  return actor;
}

export async function requireLearnManager(request: NextRequest): Promise<ToolsActor> {
  const actor = await requireModuleActor(request, LEARN_MODULE, 'E-Learning');
  if (!isLearnManager(actor)) throw new AccessError('การสร้างหลักสูตรและดูผลการเรียนเปิดให้เฉพาะบัญชีส่วนตัวของทีม SHE');
  return actor;
}

/** Central courses belong to Tools admins; a company's course belongs to that company's SHE team. */
export function canManageCourse(actor: Pick<ToolsActor, 'isAdmin' | 'companyId'>, course: { company_id: string }) {
  return actor.isAdmin || (course.company_id !== CENTRAL && course.company_id === actor.companyId);
}
