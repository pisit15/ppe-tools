# EA SHE PPE Dashboard — Claude Instructions

## What This Is
ระบบจัดการ PPE (Personal Protective Equipment) ที่ **tools.eashe.org/ppe** สำหรับบริษัท AMT
ใช้ติดตามสต๊อก, เบิก-รับคืน, รายงาน และวิเคราะห์การใช้อุปกรณ์ความปลอดภัย

## Tech Stack
- **Next.js 16+** (App Router) + **React 19** + **TypeScript** + **Tailwind CSS 4**
- **Supabase PostgreSQL** (database + auth)
- **Vercel** auto-deploy จาก `main` branch
- **UI Language**: Thai | **Code Language**: English

## Critical Constraints

### ALWAYS
- ใช้ `company_id = 'amt'` ทุก query ทั้ง GET และ POST
- อ่านค่า enum จาก `src/lib/constants.ts` ก่อนใช้งาน — ไฟล์นั้นคือ single source of truth
- อ่าน type definitions จาก `src/lib/types.ts` ก่อนสร้าง/แก้ไข data structures
- ใช้ VIZ color palette (ดูด้านล่าง) สำหรับทุก UI component
- ใช้ `'use client'` + `export const dynamic = 'force-dynamic'` ที่ต้นไฟล์ทุก page
- Handle Supabase errors ด้วย try/catch + return JSON error response
- ใช้ `.select('*, ppe_products(name, type, image_url)')` เมื่อ query transactions
- ทุก migration ที่สร้างตารางใหม่ใน `public` ต้องมี grant ในไฟล์เดียวกัน (ตั้งแต่ 30 ต.ค. 2026 Supabase ไม่ auto-grant ให้ตารางใหม่แล้ว):
  `grant select, insert, update, delete on public.<table> to service_role;`
  ถ้ามี serial/identity column ให้เพิ่ม `grant usage, select on sequence public.<table>_id_seq to service_role;`
  ลืม grant → API ได้ error `permission denied` หลัง deploy (build/tsc จับไม่ได้)

### NEVER
- ห้ามใช้ `alert()` / `confirm()` / `prompt()` — ใช้ Toast notification (inline state)
- ห้าม import external chart libraries (recharts, chart.js, d3, etc.) — ใช้ custom SVG/Canvas
- ห้ามใช้ native `<select>` สำหรับ list ที่มี >20 items — ใช้ searchable dropdown pattern
- ห้ามใช้ `any` ใน TypeScript — ใช้ proper types จาก `src/lib/types.ts`
- ห้ามสร้าง DB column/table ใหม่โดยไม่อัปเดต `src/lib/types.ts`
- ห้ามใช้ `focusRingColor` หรือ CSS property ที่ไม่มีจริงใน inline styles
- ห้ามลบ/เปลี่ยน migration API (`/api/ppe/bulk-import`) โดยไม่ถาม
- ห้าม grant ตารางให้ `anon` / `authenticated` (แม้ตัวอย่างใน Supabase docs จะทำ) โดยไม่ถาม — API ทุก route ใช้ service_role ผ่าน `getSupabaseServer()`

## VIZ Color Palette (Tableau-inspired)
ประกาศใน component level ทุกหน้า:
```typescript
const VIZ = {
  primary: '#4E79A7',    // Headers, links, KPI numbers
  secondary: '#F28E2B',  // Warnings, secondary actions  
  accent: '#E15759',     // Alerts, stock-out, danger
  positive: '#59A14F',   // Stock-in, positive values, success
  neutral: '#BAB0AC',    // Borders, muted text
  muted: '#D4D4D4',      // Disabled states
  bg: '#EEEEEE',         // Background fills
  text: '#333333',       // Primary body text
  lightText: '#666666',  // Secondary/caption text
  grid: '#EEEEEE',       // Chart gridlines
};
```

## UI Patterns

### Card Style
```
className="bg-white rounded-xl border border-gray-100 shadow-sm p-6"
```
KPI cards: เพิ่ม colored left border `style={{ borderLeft: '4px solid ${VIZ.primary}' }}`

### Searchable Dropdown
ใช้ shared component `src/components/ui/SearchableDropdown.tsx` (ค้นหา, ลูกศร/Enter/Esc, ลอยเหนือตารางได้)
ตัวอย่างการใช้: เลือกผู้เบิกและฝ่ายใน `src/components/ppe/slip/SlipPage.tsx`

### Toast Notification
```typescript
const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
// Auto-dismiss after 3s
useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 3000); return () => clearTimeout(t); } }, [toast]);
```

### Table Pattern
- Sortable columns (click header to toggle asc/desc)
- Pagination (30 items/page)
- Search input ด้วย `text-gray-900 placeholder:text-gray-400`

## Canonical API Route Example
`src/app/api/ppe/transactions/route.ts` เป็น reference pattern:
```typescript
import { NextRequest, NextResponse } from 'next/server';
import { supabase, getSupabaseServer } from '@/lib/supabase';
import type { CreateTransactionInput } from '@/lib/types';

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const companyId = searchParams.get('company_id') || 'default';
    const limit = parseInt(searchParams.get('limit') || '100');

    let db;
    try { db = getSupabaseServer(); } catch { db = supabase; }
    
    let query = db
      .from('ppe_transactions')
      .select('*, ppe_products(name, type, image_url)')
      .eq('company_id', companyId);

    const { data, error } = await query
      .order('transaction_date', { ascending: false })
      .limit(limit);

    if (error) throw error;
    return NextResponse.json({ data });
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
    const body = (await request.json()) as CreateTransactionInput;
    // validate required fields
    if (!body.company_id || !body.transaction_type || !body.quantity) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }
    let db;
    try { db = getSupabaseServer(); } catch { db = supabase; }
    const { data, error } = await db
      .from('ppe_transactions')
      .insert([body])
      .select();
    if (error) throw error;
    return NextResponse.json({ data: data[0] }, { status: 201 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: 'Failed to create transaction', detail: msg },
      { status: 500 }
    );
  }
}
```
**Pattern สำคัญ**: `let db; try { db = getSupabaseServer(); } catch { db = supabase; }` — ทุก route ต้องมี fallback นี้

## Database Schema (Quick Reference)

| Table | Key Columns | Notes |
|-------|------------|-------|
| `ppe_products` | id, company_id, name, type, unit, min_stock, is_active | 209 rows (AMT) |
| `ppe_transactions` | id, company_id, product_id, transaction_type, quantity, employee_code, transaction_date | 935+ rows, FK → ppe_products |
| `ppe_employees` | id, company_id, employee_code, name, department, is_active | 135 rows |
| `ppe_stock_summary` | product_id, name, type, total_in, total_out, current_stock, min_stock | **VIEW** (read-only) |

Enum ทั้งหมดอยู่ใน `src/lib/constants.ts` — อ่านจากไฟล์นั้นเสมอ ไม่ hardcode

## File Map

```
src/app/ppe/
├── page.tsx            # Stock: status piles, run-out chart, one row per model, add/edit/switch off products (/ppe/inventory redirects here)
├── layout.tsx          # Shared layout: PPE menu + tabs of pages that share a menu entry
├── stock-in/page.tsx   # Stock-in & return: one PO, several products (components/ppe/slip)
├── stock-out/page.tsx  # Stock-out & borrow: one person and day, several products (components/ppe/slip)
├── employees/page.tsx  # Employee CRUD with department filter cards
├── history/page.tsx    # Transaction history with charts & filterable table
└── reports/
    ├── page.tsx        # Usage report: departments, products or people by month, detail per cell, Excel
    └── product/page.tsx # Per-product detail report

src/app/api/ppe/
├── products/route.ts      # CRUD products
├── transactions/route.ts  # CRUD transactions (canonical example); POST with `items` saves a whole slip or nothing
├── employees/route.ts     # CRUD employees
├── stock/route.ts         # Stock summary queries
├── menu-counts/route.ts   # Numbers in the menu: to order, requests waiting
└── bulk-import/route.ts   # Batch data import

src/lib/
├── constants.ts  # PPE_TYPES, UNIT_TYPES, TRANSACTION_TYPES, DEPARTMENTS, COLORS
├── types.ts      # All TypeScript types
├── ppe-order.ts  # Purchasing formula (owned by the purchasing department — do not change)
├── ppe-slip.ts   # Slips: checks what is saved, groups entries, usual products and people
├── ppe-stock.ts  # Groups sizes into models and sorts products for the stock page
└── supabase.ts   # Supabase client (browser + server)

src/components/
├── AuthProvider.tsx    # Auth context
├── PPELoginPage.tsx   # PPE login UI
├── PPEMenu.tsx        # PPE menu: sidebar on computers, tab bar on phones
├── ppe/stock/         # Parts of the stock page
├── ppe/report/        # Parts of the usage report
├── ppe/slip/          # Stock-out and stock-in page (SlipPage) and its parts
├── Sidebar.tsx        # Sidebar of Chemical and SHE Workforce
└── ui/SearchableDropdown.tsx  # Shared searchable dropdown for lists over 20 items
```

## Git Workflow
- ทำงานบน `main` ตรง (ไม่มี feature branch — deploy ทุก push)
- Commit message: ภาษาอังกฤษ, สั้นกระชับ, บอก "what changed"
```bash
git -c user.email="pisit15@users.noreply.github.com" -c user.name="pisit15" commit -m "redesign history page with charts and product names"
git push origin main
```
- Push ทุกครั้งหลัง commit (Vercel auto-deploy)
- ก่อน push ให้ verify ว่า TypeScript compile ผ่าน

### Credential setup (persist across Cowork sessions)
GitHub PAT ถูกเก็บไว้ที่ `<MOUNT>/.credentials/github-token` (fine-grained, pisit15/ppe-tools Contents RW, หมดอายุ 30 วัน) พร้อม helper script `git-credential-helper.sh` ที่อ่าน token ให้ git
Session ใหม่ที่ต้องการ push ให้ clone repo แล้วรันคำสั่งเดียว (แทนที่ `<MOUNT>` ด้วยพาธของ mount folder):
```bash
git config credential.helper "!'<MOUNT>/.credentials/git-credential-helper.sh'"
```
ตัวอย่าง mount path ของเครื่อง Jobs: `/sessions/<session>/mnt/EA Dashboard`

## Testing & Validation
- โปรเจกต์นี้ยังไม่มี test suite
- เมื่อแก้ logic ให้ verify ด้วยการ build: `npm run build`
- ตรวจ TypeScript errors: `npx tsc --noEmit`
- ตรวจ runtime ด้วยการเปิด browser ที่ tools.eashe.org/ppe หลัง deploy
