-- Vehicle decision 'guard': SHE leaves the entry decision to the guard, who follows the request's conditions.
-- Also the default outcome when SHE approves without choosing per vehicle (pending → guard).
alter table public.visitor_vehicles drop constraint if exists visitor_vehicles_decision_check;
alter table public.visitor_vehicles add constraint visitor_vehicles_decision_check check (decision in ('allowed','pending','outside','guard'));
