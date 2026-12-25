import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServer } from '@/lib/supabase';
import { ppeCompany, requirePPEActor } from '@/lib/ppe-access';
import { calculateOrderRows, isOrderPeriod, leadTimeDays, orderDateRange, orderMonths } from '@/lib/ppe-order';
import { readRows } from '@/lib/ppe-rows';
import { orderedQuantities } from '@/lib/ppe-stock';
import { AccessError, apiError } from '@/lib/toolsSession';
import type { PPEOrderRemark, PPEOrderSettings, PPEProduct, PPEStockSummary, PPETransaction } from '@/lib/types';

const LIMIT = 20000;

/**
 * The two numbers in the PPE menu for one company: products to order (purchasing's formula, minus those
 * whose order quantity is already entered) and requests waiting for approval.
 */
export async function GET(request: NextRequest) {
  try {
    const actor = await requirePPEActor(request, true);
    const company = ppeCompany(request, actor);
    // The browser sends the last month of the formula, so the menu and the pages agree on the date.
    const period = request.nextUrl.searchParams.get('period');
    if (!isOrderPeriod(period)) throw new AccessError('ช่วงเวลาไม่ถูกต้อง', 400);
    const { start, end } = orderDateRange(period);
    const db = getSupabaseServer();
    const [products, stocks, transactions, settings, remarks, requests] = await Promise.all([
      readRows<PPEProduct>(LIMIT, (from, to) => db.from('ppe_products').select('id, name, is_active, can_reorder', { count: 'exact' })
        .eq('company_id', company).order('id').range(from, to)),
      readRows<PPEStockSummary>(LIMIT, (from, to) => db.from('ppe_stock_availability').select('product_id, current_stock', { count: 'exact' })
        .eq('company_id', company).order('product_id').range(from, to)),
      readRows<PPETransaction>(LIMIT, (from, to) => db.from('ppe_transactions').select('product_id, transaction_type, quantity, transaction_date', { count: 'exact' })
        .eq('company_id', company).in('transaction_type', ['stock_out', 'borrow']).gte('transaction_date', start).lte('transaction_date', end).order('id').range(from, to)),
      db.from('ppe_order_settings').select('*').eq('company_id', company).maybeSingle(),
      db.from('ppe_order_remarks').select('product_id, actual_order_qty').eq('company_id', company).eq('period', period),
      db.from('ppe_requests').select('id', { count: 'exact', head: true }).eq('company_id', company).eq('status', 'pending'),
    ]);
    const error = settings.error || remarks.error || requests.error;
    if (error) throw error;
    const ordered = orderedQuantities((remarks.data || []) as PPEOrderRemark[]);
    const rows = calculateOrderRows({
      products, stocks, transactions, months: orderMonths(period), leadMonths: leadTimeDays(settings.data as PPEOrderSettings | null) / 30,
    });
    return NextResponse.json({ data: {
      order: rows.filter(row => row.requiresOrder && !ordered.has(row.product.id)).length,
      requests: requests.count || 0,
    } });
  } catch (error) {
    return apiError(error);
  }
}
