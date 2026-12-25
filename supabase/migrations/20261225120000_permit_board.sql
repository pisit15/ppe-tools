-- Work Permit redesign (25 Dec 2026): running numbers and light rows for the daily board and the list.
-- Additive only: no existing column, function or row is changed, so the pages already deployed keep working.
-- No new table, so no new table grant is needed. Functions are granted to service_role only.

alter table public.wp_permits add column permit_no text;
create unique index wp_permits_number on public.wp_permits(company_id,permit_no) where permit_no is not null;

-- WP-YYMM-NNN, given once when a request is first sent, per company and month (Bangkok time). Drafts have no number.
create function public.wp_number_permit() returns trigger language plpgsql security invoker set search_path=public as $$
declare prefix text; n integer;
begin
 if old.permit_no is not null then new.permit_no:=old.permit_no; return new; end if;
 new.permit_no:=null;
 if new.status in ('draft','cancelled') then return new; end if;
 prefix:='WP-'||to_char(now() at time zone 'Asia/Bangkok','YYMM')||'-';
 perform pg_advisory_xact_lock(hashtextextended('wp_permit_no:'||new.company_id||':'||prefix,0));
 select coalesce(max(substr(permit_no,length(prefix)+1)::integer),0)+1 into n from wp_permits where company_id=new.company_id and permit_no like prefix||'%';
 new.permit_no:=prefix||lpad(n::text,greatest(3,length(n::text)),'0');
 return new;
end; $$;
create trigger wp_permit_number before update on public.wp_permits for each row execute function public.wp_number_permit();
revoke all on function public.wp_number_permit() from public,anon,authenticated;
grant execute on function public.wp_number_permit() to service_role;

-- One permit without its form templates, signature images, attachments and archived copies.
-- Mirrors permitRow() in src/lib/permit/board.ts.
create function public.wp_permit_row(p public.wp_permits) returns jsonb language sql stable security invoker set search_path=public as $$
select jsonb_build_object(
 'id',p.id,'permit_no',p.permit_no,'created_by',p.created_by,'status',p.status,'version',p.version,
 'title',p.data->>'title','location',p.data->>'location','spot',coalesce(p.data->>'spot',''),'contractorName',p.data->>'contractorName',
 'startsAt',p.data->>'startsAt','endsAt',p.data->>'endsAt','project',coalesce((p.data->>'project')::boolean,false),'workerCount',(p.data->>'workerCount')::integer,
 'approvers',coalesce(p.data->'approvers','{}'::jsonb),'requester',coalesce(p.data->'events'->0->>'name',''),
 'forms',(select coalesce(jsonb_agg(jsonb_build_object('code',f->'template'->>'code','name',f->'template'->>'name','roles',f->'template'->'config'->'roles') order by n),'[]'::jsonb) from jsonb_array_elements(p.data->'forms') with ordinality x(f,n)),
 'signatures',(select coalesce(jsonb_agg(jsonb_build_object('stage',s->>'stage','role',s->>'role','name',s->>'name','at',s->>'at') order by n),'[]'::jsonb) from jsonb_array_elements(p.data->'signatures') with ordinality x(s,n) where s->>'stage' not like 'superseded:%'),
 'last',(select jsonb_build_object('action',e->>'action','name',e->>'name','at',e->>'at','note',left(e->>'note',300)) from jsonb_array_elements(p.data->'events') with ordinality x(e,n) where e->>'action'<>'edit' and not (e->>'action'='inspect' and e->>'note' like 'บันทึกตรวจ:%') order by n desc limit 1));
$$;
revoke all on function public.wp_permit_row(public.wp_permits) from public,anon,authenticated;
grant execute on function public.wp_permit_row(public.wp_permits) to service_role;

-- Everything still open, plus everything whose time overlaps [p_from,p_to).
-- A request that was ever sent carries a signature. Unsent drafts are visible to their owner only, and not at all once discarded.
create function public.wp_board(p_company text,p_actor text,p_own boolean,p_from timestamptz,p_to timestamptz)
returns jsonb language sql stable security invoker set search_path=public as $$
select coalesce(jsonb_agg(public.wp_permit_row(p) order by p.data->>'startsAt',p.id),'[]'::jsonb) from public.wp_permits p
where p.company_id=p_company and (not p_own or p.created_by=p_actor) and (p.created_by=p_actor or jsonb_array_length(p.data->'signatures')>0)
 and not (p.status='cancelled' and jsonb_array_length(p.data->'signatures')=0)
 and (p.status in ('draft','active','suspended','closing')
  or (p.status in ('submitted','approved') and (p.data->>'endsAt')::timestamptz>now())
  or ((p.data->>'startsAt')::timestamptz<p_to and (p.data->>'endsAt')::timestamptz>p_from));
$$;
revoke all on function public.wp_board(text,text,boolean,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.wp_board(text,text,boolean,timestamptz,timestamptz) to service_role;

-- Searchable, sortable list. Status codes are the ones shown on screen (see codeOf() in board.ts).
create function public.wp_permit_list(p_company text,p_actor text,p_own boolean,p_query text,p_status text,p_sort text,p_desc boolean,p_offset integer,p_limit integer)
returns jsonb language sql stable security invoker set search_path=public as $$
with scoped as (
 select p as permit,p.id,p.created_at,p.permit_no,(p.data->>'startsAt')::timestamptz as starts,
  case when p.status in ('active','suspended') and (p.data->>'endsAt')::timestamptz<=now() then 'over'
   when p.status in ('submitted','approved') and (p.data->>'endsAt')::timestamptz<=now() then 'lapsed'
   else (jsonb_build_object('draft','draft','submitted','wait','approved','ready','active','work','suspended','stop','closing','check','closed','done','cancelled','cancel'))->>p.status end as code,
  -- Thai order: a leading vowel sorts after the consonant it is written before.
  regexp_replace(lower(p.data->>'title'),'([เแโใไ])([ก-ฮ])','\2\1','g') collate "C" as by_title,
  regexp_replace(lower(p.data->>'location'),'([เแโใไ])([ก-ฮ])','\2\1','g') collate "C" as by_area,
  (select coalesce(string_agg(f->'template'->>'code',' ' order by f->'template'->>'code'),'') from jsonb_array_elements(p.data->'forms') f) collate "C" as by_kind
 from public.wp_permits p
 where p.company_id=p_company and (not p_own or p.created_by=p_actor) and (p.created_by=p_actor or jsonb_array_length(p.data->'signatures')>0)
  and not (p.status='cancelled' and jsonb_array_length(p.data->'signatures')=0)
  and (p_query='' or strpos(lower(concat_ws(' ',p.permit_no,left(p.id::text,8),p.data->>'title',p.data->>'location',p.data->>'spot',p.data->>'contractorName',p.data->'events'->0->>'name')),lower(p_query))>0)
), filtered as (select * from scoped where p_status='all' or code=p_status)
, paged as (
 select permit,row_number() over (order by
  case when p_sort='title' and not p_desc then by_title end,case when p_sort='title' and p_desc then by_title end desc,
  case when p_sort='area' and not p_desc then by_area end,case when p_sort='area' and p_desc then by_area end desc,
  case when p_sort='kind' and not p_desc then by_kind end,case when p_sort='kind' and p_desc then by_kind end desc,
  case when p_sort='date' and not p_desc then starts end,case when p_sort='date' and p_desc then starts end desc,
  case when p_sort='status' and not p_desc then code end,case when p_sort='status' and p_desc then code end desc,
  case when p_sort='no' and not p_desc then permit_no end nulls first,case when p_sort='no' and p_desc then permit_no end desc nulls first,
  created_at desc,id) as n
 from filtered)
select jsonb_build_object('data',(select coalesce(jsonb_agg(public.wp_permit_row(permit) order by n),'[]'::jsonb) from paged where n>greatest(p_offset,0) and n<=greatest(p_offset,0)+least(greatest(p_limit,1),100)),
 'total',(select count(*) from filtered));
$$;
revoke all on function public.wp_permit_list(text,text,boolean,text,text,text,boolean,integer,integer) from public,anon,authenticated;
grant execute on function public.wp_permit_list(text,text,boolean,text,text,text,boolean,integer,integer) to service_role;

-- Other work in the same area at the same time. Drafts and finished work do not count.
create function public.wp_clashes(p_company text,p_location text,p_from timestamptz,p_to timestamptz,p_exclude uuid)
returns jsonb language sql stable security invoker set search_path=public as $$
select coalesce(jsonb_agg(public.wp_permit_row(p) order by p.data->>'startsAt',p.id),'[]'::jsonb) from public.wp_permits p
where p.company_id=p_company and p.data->>'location'=p_location and p.id is distinct from p_exclude
 and p.status in ('submitted','approved','active','suspended','closing')
 and (p.data->>'startsAt')::timestamptz<p_to and (p.data->>'endsAt')::timestamptz>p_from
 and ((p.data->>'endsAt')::timestamptz>now() or p.status in ('active','suspended'));
$$;
revoke all on function public.wp_clashes(text,text,timestamptz,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.wp_clashes(text,text,timestamptz,timestamptz,uuid) to service_role;
