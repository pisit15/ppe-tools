import { NextRequest, NextResponse } from 'next/server';
import { supabase, getSupabaseServer } from '@/lib/supabase';
import type { CreateTransactionInput } from '@/lib/types';
import { ppeDatabaseError, requirePPEActor } from '@/lib/ppe-access';
import { AccessError, apiError, assertCompany, type ToolsActor } from '@/lib/toolsSession';
import { isIssueType, parseSlip, thaiDate } from '@/lib/ppe-slip';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const companyId = searchParams.get('company_id') || 'default';
    const productId = searchParams.get('product_id');
    const startDate = searchParams.get('start_date');
    const endDate = searchParams.get('end_date');
    const limit = parseInt(searchParams.get('limit') || '100');

    let db;
    try { db = getSupabaseServer(); } catch { db = supabase; }

    const buildQuery = () => {
      let query = db
        .from('ppe_transactions')
        .select('*, ppe_products(name, type, image_url)');

      // Admin view: 'all' / 'admin' returns data across all companies
      if (companyId !== 'all' && companyId !== 'admin') {
        query = query.eq('company_id', companyId);
      }

      if (productId) {
        query = query.eq('product_id', productId);
      }

      if (startDate) {
        query = query.gte('transaction_date', startDate);
      }

      if (endDate) {
        query = query.lte('transaction_date', endDate);
      }

      // Many movements share a day: the id decides the order between pages, so none is read twice or skipped.
      return query.order('transaction_date', { ascending: false }).order('created_at', { ascending: false }).order('id');
    };

    // Supabase caps each response at 1000 rows (PostgREST max-rows),
    // so fetch in pages until we reach `limit` or run out of rows.
    const PAGE_SIZE = 1000;
    const rows: unknown[] = [];
    let offset = 0;
    while (offset < limit) {
      const end = Math.min(offset + PAGE_SIZE, limit) - 1;
      const { data, error } = await buildQuery().range(offset, end);
      if (error) throw error;
      if (data) rows.push(...data);
      if (!data || data.length < end - offset + 1) break;
      offset += PAGE_SIZE;
    }

    return NextResponse.json({ data: rows });
  } catch (error) {
    console.error('Error fetching transactions:', error);
    return NextResponse.json(
      { error: 'Failed to fetch transactions' },
      { status: 500 }
    );
  }
}

/** Saves a whole slip in one insert: every line is stored, or none. The stock guard in the database checks each line. */
async function saveSlip(body: Record<string, unknown>, actor: ToolsActor) {
  const slip = parseSlip(body, thaiDate(new Date()));
  if (typeof slip === 'string') throw new AccessError(slip, 400);
  assertCompany(actor, slip.company_id, true);
  const db = getSupabaseServer();
  const ids = slip.items.map(item => item.product_id);
  const { data: products, error: productError } = await db.from('ppe_products').select('id, name, unit, is_active').eq('company_id', slip.company_id).in('id', ids);
  if (productError) ppeDatabaseError(productError);
  const productOf = new Map((products as { id: string; name: string; unit: string; is_active: boolean | null }[]).map(product => [product.id, product]));
  if (ids.some(id => !productOf.has(id))) throw new AccessError('สินค้าไม่ได้อยู่ในบริษัทนี้', 409);
  const closed = ids.map(id => productOf.get(id)!).find(product => product.is_active === false);
  if (closed) throw new AccessError(`“${closed.name}” ปิดใช้งานแล้ว กรุณาเอาออกจากใบ`, 409);

  let employee: { name: string; department: string | null; is_active: boolean | null } | null = null;
  if (slip.employee_code) {
    const { data, error } = await db.from('ppe_employees').select('name, department, is_active').eq('company_id', slip.company_id).eq('employee_code', slip.employee_code).maybeSingle();
    if (error) throw error;
    if (!data) throw new AccessError('ไม่พบพนักงานนี้ในบริษัท', 409);
    employee = data;
    if (isIssueType(slip.transaction_type) && data.is_active === false) throw new AccessError('พนักงานนี้ปิดใช้งานแล้ว กรุณาเลือกผู้รับคนอื่น', 409);
  }
  const { data, error } = await db.from('ppe_transactions').insert(slip.items.map(item => ({
    company_id: slip.company_id, product_id: item.product_id, transaction_type: slip.transaction_type, quantity: item.quantity, unit: productOf.get(item.product_id)!.unit,
    transaction_date: slip.transaction_date, po_number: slip.po_number, employee_code: slip.employee_code, employee_name: employee?.name || null,
    department: slip.department || employee?.department || null, notes: slip.notes, recorded_by: actor.displayName,
  }))).select('id');
  if (error?.code === 'P0001' && isIssueType(slip.transaction_type)) {
    // Somebody else took some in the meantime: say which product, so that the slip can be corrected.
    const { data: stocks } = await db.from('ppe_stock_availability').select('product_id, available_stock').in('product_id', ids);
    const left = new Map(((stocks || []) as { product_id: string; available_stock: number }[]).map(stock => [stock.product_id, stock.available_stock]));
    const short = slip.items.filter(item => item.quantity > (left.get(item.product_id) ?? 0)).map(item => `“${productOf.get(item.product_id)!.name}” พร้อมเบิก ${Math.max(0, left.get(item.product_id) ?? 0)}`);
    if (short.length) throw new AccessError(`ของไม่พอ ${short.join(', ')} ยังไม่ได้บันทึกรายการใดในใบนี้`, 409);
  }
  if (error) ppeDatabaseError(error);
  return NextResponse.json({ data: { ids: (data as { id: string }[]).map(row => row.id) } }, { status: 201 });
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requirePPEActor(request, true);
    const received = await request.json();
    if (received && typeof received === 'object' && 'items' in received) return await saveSlip(received as Record<string, unknown>, actor);
    const body = received as CreateTransactionInput;
    const {
      company_id,
      product_id,
      transaction_type,
      quantity,
      unit,
      transaction_date,
      po_number,
      employee_code,
      employee_name,
      department,
      notes,
      recorded_by,
    } = body;

    if (!company_id || !transaction_type || !quantity) {
      return NextResponse.json(
        { error: 'Missing required fields (company_id, transaction_type, quantity)' },
        { status: 400 }
      );
    }

    assertCompany(actor, company_id, true);
    const db = getSupabaseServer();
    // Previously selected employees may have been deactivated in another session.
    // Returns remain possible, and existing request receipts keep their own workflow.
    if (employee_code && ['stock_out', 'borrow'].includes(transaction_type)) {
      const { data: employee, error: employeeError } = await db.from('ppe_employees')
        .select('is_active').eq('company_id', company_id).eq('employee_code', employee_code).maybeSingle();
      if (employeeError) throw employeeError;
      if (employee?.is_active === false) throw new AccessError('พนักงานนี้ปิดใช้งานแล้ว กรุณาเลือกผู้รับคนอื่น', 409);
    }
    const { data, error } = await db
      .from('ppe_transactions')
      .insert([
        {
          company_id,
          product_id,
          transaction_type,
          quantity,
          unit,
          transaction_date: transaction_date || new Date().toISOString().split('T')[0],
          po_number,
          employee_code,
          employee_name,
          department,
          notes,
          recorded_by,
        },
      ])
      .select();

    if (error) ppeDatabaseError(error);

    return NextResponse.json({ data: data![0] }, { status: 201 });
  } catch (error: unknown) {
    return apiError(error);
  }
}
