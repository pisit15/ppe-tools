-- First Aid · 10 Dec 2026
-- Shared bottles (Betadine scrub 500 ml and the like) are taken out of stock one bottle at a time when opened, and each
-- use is counted without touching stock. Two optional numbers per item let the screens estimate what is left in the
-- opened bottle ("ใช้ไป 8 ครั้ง ≈ 240/500 ml"), so a new bottle is prepared before the open one runs dry. Display only:
-- stock stays counted in bottles.
alter table public.fa_items
  add column if not exists container_ml integer,
  add column if not exists use_ml integer;
alter table public.fa_items drop constraint if exists fa_items_container_ml_range;
alter table public.fa_items add constraint fa_items_container_ml_range check (container_ml is null or container_ml between 1 and 100000);
alter table public.fa_items drop constraint if exists fa_items_use_ml_range;
alter table public.fa_items add constraint fa_items_use_ml_range check (use_ml is null or use_ml between 1 and 10000);
