-- First Aid · 10 Dec 2026
-- The shared defaults (until now pictures only) can also carry a usage note and a warning, written once by an EA SHE
-- admin. Every company's item whose name matches a keyword shows them unless the company wrote its own text for that
-- item; a company's own text always wins. An entry may now have notes without a picture, so image_path may be empty.
alter table public.fa_default_images alter column image_path drop not null;
alter table public.fa_default_images
  add column if not exists usage_note text not null default '',
  add column if not exists warning_note text not null default '';
alter table public.fa_default_images drop constraint if exists fa_default_images_usage_note_length;
alter table public.fa_default_images add constraint fa_default_images_usage_note_length check (char_length(usage_note) <= 300);
alter table public.fa_default_images drop constraint if exists fa_default_images_warning_note_length;
alter table public.fa_default_images add constraint fa_default_images_warning_note_length check (char_length(warning_note) <= 300);
-- An entry has to give something: a picture, a usage note or a warning.
alter table public.fa_default_images drop constraint if exists fa_default_images_has_content;
alter table public.fa_default_images add constraint fa_default_images_has_content check (image_path is not null or usage_note <> '' or warning_note <> '');
