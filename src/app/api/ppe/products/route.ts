import { NextRequest, NextResponse } from 'next/server';
import { supabase, getSupabaseServer } from '@/lib/supabase';
import type { CreateProductInput } from '@/lib/types';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const companyId = searchParams.get('company_id') || 'default';
    const limit = parseInt(searchParams.get('limit') || '') || 1000;

    let db;
    try { db = getSupabaseServer(); } catch { db = supabase; }

    const buildQuery = () => {
      let query = db
        .from('ppe_products')
        .select('*');

      // Admin view: 'all' / 'admin' returns data across all companies
      if (companyId !== 'all' && companyId !== 'admin') {
        query = query.eq('company_id', companyId);
      }

      // Companies share product names; the id keeps each row on exactly one page.
      return query.order('name').order('id');
    };

    // Supabase caps each response at 1000 rows (PostgREST max-rows),
    // so fetch in pages until we reach `limit` or run out of rows.
    const PAGE_SIZE = 1000;
    const rows: unknown[] = [];
    for (let offset = 0; offset < limit; offset += PAGE_SIZE) {
      const end = Math.min(offset + PAGE_SIZE, limit) - 1;
      const { data, error } = await buildQuery().range(offset, end);
      if (error) throw error;
      rows.push(...data);
      if (data.length < end - offset + 1) break;
    }

    return NextResponse.json({ data: rows });
  } catch (error) {
    console.error('Error fetching products:', error);
    return NextResponse.json(
      { error: 'Failed to fetch products' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as CreateProductInput;
    const { company_id, name, type, unit, image_url, min_stock, is_active, can_reorder } = body;

    if (can_reorder !== undefined && typeof can_reorder !== 'boolean') {
      return NextResponse.json({ error: 'can_reorder must be a boolean' }, { status: 400 });
    }

    if (!company_id || !name || !type) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // Use service role key if available, fall back to anon key
    let db;
    try { db = getSupabaseServer(); } catch { db = supabase; }
    const { data, error } = await db
      .from('ppe_products')
      .insert([
        {
          company_id,
          name,
          type,
          unit: unit || 'ชิ้น',
          image_url,
          min_stock: min_stock || 0,
          is_active: is_active !== false,
          can_reorder: can_reorder ?? true,
        },
      ])
      .select();

    if (error) {
      console.error('Supabase insert error:', error);
      return NextResponse.json(
        { error: 'Failed to create product', detail: error.message, code: error.code, hint: error.hint },
        { status: 500 }
      );
    }

    return NextResponse.json({ data: data[0] }, { status: 201 });
  } catch (error: unknown) {
    console.error('Error creating product:', error);
    const msg = error instanceof Error ? error.message : JSON.stringify(error);
    return NextResponse.json(
      { error: 'Failed to create product', detail: msg },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, ...updates } = body;

    if (!id) {
      return NextResponse.json({ error: 'Missing product id' }, { status: 400 });
    }

    if ('can_reorder' in updates && typeof updates.can_reorder !== 'boolean') {
      return NextResponse.json({ error: 'can_reorder must be a boolean' }, { status: 400 });
    }

    let db;
    try { db = getSupabaseServer(); } catch { db = supabase; }
    const { data, error } = await db
      .from('ppe_products')
      .update(updates)
      .eq('id', id)
      .select();

    if (error) {
      console.error('Supabase update error:', error);
      return NextResponse.json(
        { error: 'Failed to update product', detail: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ data: data?.[0] });
  } catch (error: unknown) {
    console.error('Error updating product:', error);
    const msg = error instanceof Error ? error.message : JSON.stringify(error);
    return NextResponse.json(
      { error: 'Failed to update product', detail: msg },
      { status: 500 }
    );
  }
}
