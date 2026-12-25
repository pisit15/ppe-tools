"use client";
import { useCallback, useRef, useState } from "react";
import { draftData, hasContent, type Draft, type DraftContext } from "@/lib/permit/draft";
import type { Permit } from "@/lib/permit/types";
import { keep, permitApi, PermitError } from "./api";

/**
 * The request being written. Every change is kept on this device at once; the server gets a copy when the requester
 * moves to another step, attaches a file or leaves, because each stored version adds a line to the audit history.
 */
export function useDraft(ctx: DraftContext) {
  const key = `wp-draft:${ctx.company}:${ctx.actor.key}`;
  const [draft, setDraft] = useState<Draft | null>(() => {
    try { return JSON.parse(keep.get(key) || "null") as Draft | null; } catch { return null; }
  });
  const latest = useRef(draft), queue = useRef<Promise<unknown>>(Promise.resolve()), context = useRef(ctx);
  const [saving, setSaving] = useState(false), [failed, setFailed] = useState("");

  const put = useCallback((next: Draft | null) => {
    latest.current = next;
    setDraft(next);
    if (!next || (!next.id && !hasContent(next))) keep.drop(key);
    // Files not uploaded yet stay in memory only: they are too large for device storage.
    else keep.set(key, JSON.stringify({ ...next, files: next.files.filter(f => !f.data) }));
  }, [key]);
  const change = useCallback((patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => {
    const d = latest.current;
    if (d) put({ ...d, ...(typeof patch === "function" ? patch(d) : patch), dirty: true });
  }, [put]);

  const store = useCallback(async (): Promise<Draft> => {
    const send = async (d: Draft) => permitApi<{ data: Permit }>(d.id ? `permits/${d.id}` : "permits", ctx.company, d.id ? "PUT" : "POST", { data: draftData(d, context.current), version: d.version });
    const run = queue.current.catch(() => undefined).then(async () => {
      let d = latest.current;
      if (!d) throw new Error("ไม่มีร่างที่จะบันทึก");
      if (d.id && !d.dirty) return d;
      setSaving(true);
      try {
        let r: { data: Permit };
        try { r = await send(d); }
        catch (e) {
          // Saved meanwhile from another tab or phone of the same person: keep what is on this screen.
          if (!(e instanceof PermitError) || e.status !== 409 || !d.id) throw e;
          const now = (await permitApi<{ data: Permit }>(`permits/${d.id}`, ctx.company)).data;
          if (now.status !== "draft") throw new PermitError("ใบนี้ส่งไปแล้วจากอีกหน้าจอ", 409);
          d = { ...d, version: now.version };
          r = await send(d);
        }
        const sent = new Set(d.files.map(f => f.id)), current = latest.current, before = d;
        // The person may have typed on while the save was running.
        const changed = current !== null && JSON.stringify({ ...current, version: 0 }) !== JSON.stringify({ ...before, version: 0 });
        const next: Draft = { ...(current || d), id: r.data.id, version: r.data.version, no: r.data.permit_no ?? null, savedAt: Date.now(), dirty: changed, files: (current || d).files.map(f => (sent.has(f.id) ? { ...f, data: "" } : f)) };
        if (current) put(next);
        setFailed("");
        return next;
      } catch (e) { setFailed(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ"); throw e; }
      finally { setSaving(false); }
    });
    queue.current = run;
    return run;
  }, [ctx.company, put]);
  /** Keeps the rules used when saving in step with what is on screen (templates, areas, signers). */
  const sync = useCallback((c: DraftContext) => { context.current = c; }, []);
  const current = useCallback(() => latest.current, []);
  return { draft, put, change, store, sync, current, saving, failed };
}
export type DraftStore = ReturnType<typeof useDraft>;
