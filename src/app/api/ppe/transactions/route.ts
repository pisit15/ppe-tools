import { NextRequest, NextResponse } from 'next/server';
import { supabase, getSupabaseServer } from '@/lib/supabase';
import type { CreateTransactionInput } from '@/lib/types';
import { ppeDatabaseError, requirePPEActor } from '@/lib/ppe-access';
import { AccessError, apiError, assertCompany } from '@/lib/toolsSession';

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

export async function POST(request: NextRequest) {
  try {
    const actor = await requirePPEActor(request, true);
    const body = (await request.json()) as CreateTransactionInput;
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
