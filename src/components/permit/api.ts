export class PermitError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function permitApi<T = Record<string, unknown>>(resource: string, company: string, method = "GET", body?: unknown): Promise<T> {
  const [pathname, query] = resource.split("?", 2);
  const params = new URLSearchParams(query);
  params.set("company_id", company);
  let r: Response;
  try {
    r = await fetch(`/api/permit/${pathname}?${params}`, {
      method,
      cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new PermitError("ต่ออินเทอร์เน็ตไม่ได้ ลองใหม่อีกครั้ง", 0);
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new PermitError(d.error || "ดำเนินการไม่สำเร็จ", r.status);
  return d as T;
}
export type DirectoryEntry = { actor_key: string; display_name: string; role: string };
export type Clash = { id: string; title: string; startsAt: string; endsAt: string; codes: string[] };
export const errorText = (e: unknown) => (e instanceof Error ? e.message : "ดำเนินการไม่สำเร็จ");

/** Light per-device storage. Private windows and full storage simply behave as if nothing was saved. */
export const keep = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); return true; } catch { return false; } },
  drop(key: string) { try { localStorage.removeItem(key); } catch { /* nothing to remove */ } },
};
