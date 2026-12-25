"use client";
/* eslint-disable @next/next/no-img-element -- signatures are data URLs made on this device */
import { useRef, useState } from "react";
import { keep } from "./api";

const LIMIT = 150000;
const signKey = (actor: string) => `wp-sign:${actor}`;
const isPng = (v: string | null): v is string => Boolean(v && v.length <= LIMIT && v.startsWith("data:image/png;base64,"));
export const forgetSignature = (actor: string) => keep.drop(signKey(actor));

export type Signing = { image: string; confirmed: boolean };
/** A new signing starts with the remembered drawing, never with the confirmation. */
export function newSigning(actor: string): Signing {
  const v = keep.get(signKey(actor));
  return { image: isPng(v) ? v : "", confirmed: false };
}
/**
 * Signature and the personal confirmation. The drawing can be remembered on this device for its owner only;
 * the confirmation is never remembered and must be ticked for every signature.
 */
export default function SignaturePad({ actor, name, value, onChange }: { actor: string; name: string; value: Signing; onChange: (v: Signing) => void }) {
  const [saved, setSaved] = useState(() => newSigning(actor).image);
  const [pad, setPad] = useState(!saved), [remember, setRemember] = useState(true), [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null), pen = useRef<[number, number] | null>(null), touched = useRef(false);
  const point = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const c = e.currentTarget, r = c.getBoundingClientRect();
    return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height];
  };
  function take(image: string, keepIt = remember) {
    if (image.length > LIMIT) { setError("ภาพซับซ้อนเกินไป ตัดให้เหลือเฉพาะลายเซ็น"); return; }
    setError("");
    if (keepIt) keep.set(signKey(actor), image);
    onChange({ ...value, image });
  }
  function clear() {
    const c = canvas.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    touched.current = false;
    onChange({ ...value, image: "" });
  }
  async function upload(file?: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 5_000_000) { setError("เลือกภาพ PNG หรือ JPG ไม่เกิน 5 MB"); return; }
    try {
      const picture = await createImageBitmap(file), c = canvas.current, ink = c?.getContext("2d");
      if (!c || !ink) return;
      ink.clearRect(0, 0, c.width, c.height);
      const fit = Math.min(c.width / picture.width, c.height / picture.height), w = picture.width * fit, h = picture.height * fit;
      ink.drawImage(picture, (c.width - w) / 2, (c.height - h) / 2, w, h);
      take(c.toDataURL("image/png"));
    } catch { setError("อ่านภาพไม่สำเร็จ"); }
  }
  return <div className="wp-sign">
    {!pad ? <div className="wp-sigb"><img src={saved} alt="ลายเซ็นของคุณ" /><button type="button" className="wp-lnk" onClick={() => { setPad(true); onChange({ image: "", confirmed: false }); }}>เซ็นใหม่</button></div>
      : <div>
        <canvas ref={canvas} className="wp-pad" width={600} height={240} aria-label="พื้นที่เซ็นชื่อ"
          onPointerDown={e => { const ink = e.currentTarget.getContext("2d")!; pen.current = point(e); ink.lineWidth = 4; ink.lineCap = "round"; ink.lineJoin = "round"; ink.strokeStyle = "#23364F"; e.currentTarget.setPointerCapture?.(e.pointerId); }}
          onPointerMove={e => { if (!pen.current) return; const ink = e.currentTarget.getContext("2d")!, p = point(e); ink.beginPath(); ink.moveTo(...pen.current); ink.lineTo(...p); ink.stroke(); pen.current = p; touched.current = true; }}
          onPointerUp={e => { if (pen.current && touched.current) take(e.currentTarget.toDataURL("image/png")); pen.current = null; }}
          onPointerCancel={() => { pen.current = null; }} />
        <div className="wp-sigt"><button type="button" className="wp-lnk" onClick={clear}>ล้าง</button><label className="wp-lnk">ใช้รูปลายเซ็น<input className="wp-vh" type="file" accept="image/png,image/jpeg" aria-label="ใช้รูปลายเซ็น" onChange={e => { void upload(e.target.files?.[0]); e.target.value = ""; }} /></label>
          {saved && <button type="button" className="wp-lnk" onClick={() => { setPad(false); onChange({ image: saved, confirmed: false }); }}>ใช้ลายเซ็นเดิม</button>}</div>
        <label className="wp-ck"><input type="checkbox" checked={remember} onChange={e => { setRemember(e.target.checked); if (!e.target.checked) { forgetSignature(actor); setSaved(""); } else if (value.image) keep.set(signKey(actor), value.image); }} />จำลายเซ็นนี้ไว้ในเครื่องนี้</label>
      </div>}
    {error && <p className="wp-err" role="alert">{error}</p>}
    <label className="wp-ck" style={{ alignItems: "flex-start" }}><input type="checkbox" checked={value.confirmed} onChange={e => onChange({ ...value, confirmed: e.target.checked })} />ข้าพเจ้า {name} ตรวจทานใบนี้แล้ว และลงนามด้วยตัวเอง</label>
  </div>;
}
/** What still stops the signature from being accepted, in the order the person sees it. */
export const signingHint = (v: Signing) => (!v.image ? "เซ็นชื่อก่อน" : !v.confirmed ? "ติ๊กยืนยันก่อน" : "");
