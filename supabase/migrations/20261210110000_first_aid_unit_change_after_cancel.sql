-- First Aid · 10 Dec 2026
-- The unit of an item is locked once it has stock or history, so old numbers keep their meaning (10 ห่อ must not turn
-- into 10 แผ่น). The lock also caught items whose only history was cancelled and whose stock is 0 — typically a site
-- trying the system on its first day (GTR, Gauze pad sterile 2"x2": three cancelled tickets, nothing left). Such an item
-- now accepts a new unit: no lot holds anything and every document that moved it is cancelled. Lots emptied to 0 stay
-- (they hold no quantity to reinterpret); cancelled records keep their numbers and show the new unit, as cancelled lines.
create or replace function public.fa_guard_item_fields()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  if new.unit is not distinct from old.unit and new.track_expiry is not distinct from old.track_expiry then return new; end if;
  perform 1 from public.fa_company_settings where company_id=old.company_id for update;
  if not found then raise exception 'ไม่พบข้อมูลบริษัท'; end if;
  if new.unit is distinct from old.unit and (
    exists(select 1 from public.fa_lots where company_id=old.company_id and item_id=old.id and quantity<>0)
    or exists(select 1 from public.fa_movements m join public.fa_documents d on d.id=m.document_id and d.company_id=m.company_id
              where m.company_id=old.company_id and m.item_id=old.id and d.voided_at is null)
  ) then
    raise exception 'รายการนี้มีสต็อกหรือประวัติแล้ว ไม่สามารถเปลี่ยนหน่วยนับได้ กรุณาสร้างรายการใหม่';
  end if;
  if not old.track_expiry and new.track_expiry and exists(
    select 1 from public.fa_lots where company_id=old.company_id and item_id=old.id and expiry is null and quantity>0
  ) then
    raise exception 'มีล็อตที่ยังไม่ระบุวันหมดอายุ กรุณาจัดการก่อนเปิดติดตามวันหมดอายุ';
  end if;
  return new;
end;
$$;
revoke all on function public.fa_guard_item_fields() from public,anon,authenticated;
grant execute on function public.fa_guard_item_fields() to service_role;
