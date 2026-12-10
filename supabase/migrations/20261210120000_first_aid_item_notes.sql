-- First Aid · 10 Dec 2026
-- Each company can write, per item, how it is used and a warning. Both are shown when the item is picked for a dispense
-- (staff screens and the QR page). A warning has to be acknowledged before the dispense is saved; the server checks it
-- and keeps the text that was acknowledged in fa_documents.request_payload (key "acknowledged"), so there is a record of
-- what the person was told. Written by each company's own staff, not by EA SHE.
alter table public.fa_items
  add column if not exists usage_note text not null default '',
  add column if not exists warning_note text not null default '';
alter table public.fa_items drop constraint if exists fa_items_usage_note_length;
alter table public.fa_items add constraint fa_items_usage_note_length check (char_length(usage_note) <= 300);
alter table public.fa_items drop constraint if exists fa_items_warning_note_length;
alter table public.fa_items add constraint fa_items_warning_note_length check (char_length(warning_note) <= 300);
