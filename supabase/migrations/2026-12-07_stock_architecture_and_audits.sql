-- Tenant-safe stock architecture and stock audit/reconciliation.
-- Review and apply only through an isolated migration workflow. This file is
-- intentionally not applied to any hosted project by this change.

-- ---------------------------------------------------------------------------
-- 1. Additive schema alignment with an ownership preflight.
-- ---------------------------------------------------------------------------
alter table public.stock_locations add column if not exists organization_id uuid;
alter table public.stock_balances add column if not exists organization_id uuid;
alter table public.stock_movements add column if not exists organization_id uuid;
alter table public.purchase_batches add column if not exists organization_id uuid;

-- Ownership is never inferred. Populate STOCK_OWNERSHIP_PREFLIGHT.sql and
-- have an owner approve each mapping before this migration is resumed.
do $mapping_guard$
begin
  if to_regclass('public.stock_ownership_mappings') is null then
    raise exception 'Stock ownership mappings are missing'
      using hint='Run PRODUCTS_AUDIT_2026-12-07/STOCK_OWNERSHIP_PREFLIGHT.sql, approve every mapping, then resume this migration.';
  end if;
end
$mapping_guard$;

update public.stock_locations r
set organization_id = m.organization_id
from public.stock_ownership_mappings m
where m.source_table='stock_locations' and m.source_id=r.id and r.organization_id is null;
update public.stock_balances r
set organization_id = m.organization_id
from public.stock_ownership_mappings m
where m.source_table='stock_balances' and m.source_id=r.product_id
  and m.source_location_id=r.location_id and r.organization_id is null;
update public.stock_movements r
set organization_id = m.organization_id
from public.stock_ownership_mappings m
where m.source_table='stock_movements' and m.source_id=r.id and r.organization_id is null;
update public.purchase_batches r
set organization_id = m.organization_id
from public.stock_ownership_mappings m
where m.source_table='purchase_batches' and m.source_id=r.id and r.organization_id is null;

do $preflight$
declare
  v_issue text;
begin
  if exists (select 1 from public.products where organization_id is null) then
    v_issue := 'products.organization_id contains NULL rows';
  elsif exists (select 1 from public.stock_locations where organization_id is null) then
    v_issue := 'stock_locations.organization_id contains unmapped rows';
  elsif exists (select 1 from public.stock_balances where organization_id is null) then
    v_issue := 'stock_balances.organization_id contains unmapped rows';
  elsif exists (select 1 from public.stock_movements where organization_id is null) then
    v_issue := 'stock_movements.organization_id contains unmapped rows';
  elsif exists (select 1 from public.purchase_batches where organization_id is null) then
    v_issue := 'purchase_batches.organization_id contains unmapped rows';
  elsif exists (
    select 1 from public.stock_balances b
    join public.products p on p.id=b.product_id
    where b.organization_id is distinct from p.organization_id
  ) then
    v_issue := 'stock_balances contain product/organization mismatches';
  elsif exists (
    select 1 from public.stock_movements m
    join public.products p on p.id=m.product_id
    where m.organization_id is distinct from p.organization_id
  ) then
    v_issue := 'stock_movements contain product/organization mismatches';
  elsif exists (
    select 1 from public.stock_balances b
    join public.stock_locations l on l.id=b.location_id
    where b.organization_id is distinct from l.organization_id
  ) then
    v_issue := 'stock_balances contain location/organization mismatches';
  elsif exists (
    select 1 from public.stock_movements m
    join public.stock_locations l on l.id=m.location_id
    where m.organization_id is distinct from l.organization_id
  ) then
    v_issue := 'stock_movements contain location/organization mismatches';
  elsif exists (
    select 1 from public.stock_locations
    group by organization_id, name having count(*) > 1
  ) then
    v_issue := 'duplicate location names exist within an organization';
  end if;
  if v_issue is not null then
    raise exception 'Stock ownership preflight failed: %', v_issue using errcode='23514',
      hint='Map existing rows explicitly and rerun. No ownership was guessed or changed.';
  end if;
end
$preflight$;

alter table public.stock_locations alter column organization_id set not null;
alter table public.stock_balances alter column organization_id set not null;
alter table public.stock_movements alter column organization_id set not null;
alter table public.purchase_batches alter column organization_id set not null;

alter table public.stock_locations drop constraint if exists stock_locations_name_key;
create unique index if not exists stock_locations_organization_name_uidx
  on public.stock_locations (organization_id, name);
create unique index if not exists stock_locations_organization_id_id_uidx
  on public.stock_locations (organization_id, id);
create unique index if not exists products_organization_id_id_uidx
  on public.products (organization_id, id);

alter table public.stock_locations drop constraint if exists stock_locations_organization_id_fkey;
alter table public.stock_locations add constraint stock_locations_organization_id_fkey
  foreign key (organization_id) references public.organizations(id) on delete restrict;
alter table public.stock_balances drop constraint if exists stock_balances_product_org_fk;
alter table public.stock_balances add constraint stock_balances_product_org_fk
  foreign key (organization_id, product_id) references public.products(organization_id, id) on delete restrict;
alter table public.stock_balances drop constraint if exists stock_balances_location_org_fk;
alter table public.stock_balances add constraint stock_balances_location_org_fk
  foreign key (organization_id, location_id) references public.stock_locations(organization_id, id) on delete restrict;
alter table public.stock_movements drop constraint if exists stock_movements_product_org_fk;
alter table public.stock_movements add constraint stock_movements_product_org_fk
  foreign key (organization_id, product_id) references public.products(organization_id, id) on delete restrict;
alter table public.stock_movements drop constraint if exists stock_movements_location_org_fk;
alter table public.stock_movements add constraint stock_movements_location_org_fk
  foreign key (organization_id, location_id) references public.stock_locations(organization_id, id) on delete restrict;
alter table public.purchase_batches drop constraint if exists purchase_batches_organization_id_fkey;
alter table public.purchase_batches add constraint purchase_batches_organization_id_fkey
  foreign key (organization_id) references public.organizations(id) on delete restrict;
alter table public.purchase_batches drop constraint if exists purchase_batches_product_org_fk;
alter table public.purchase_batches add constraint purchase_batches_product_org_fk
  foreign key (organization_id, product_id) references public.products(organization_id, id) on delete restrict;
alter table public.purchase_batches drop constraint if exists purchase_batches_supplier_org_fk;
alter table public.purchase_batches add constraint purchase_batches_supplier_org_fk
  foreign key (organization_id, supplier_id) references public.suppliers(organization_id, id) on delete restrict;

alter table public.stock_balances drop constraint if exists stock_balances_pkey;
alter table public.stock_balances add primary key (organization_id, product_id, location_id);
create unique index if not exists purchase_batches_organization_request_uidx
  on public.purchase_batches (organization_id, request_id) where request_id is not null;
create table if not exists public.stock_adjustment_requests (
  organization_id uuid not null references public.organizations(id) on delete restrict,
  request_id uuid not null,
  adjustments jsonb not null,
  reason text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (organization_id, request_id)
);
revoke all on public.stock_adjustment_requests from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Tenant-scoped stock and purchase permissions/policies.
-- ---------------------------------------------------------------------------
do $drop_stock_policies$
declare p record;
begin
  for p in select tablename, policyname from pg_policies
    where schemaname='public' and tablename in ('stock_locations','stock_balances','stock_movements','purchase_batches') loop
    execute format('drop policy if exists %I on public.%I', p.policyname, p.tablename);
  end loop;
end
$drop_stock_policies$;
drop policy if exists stock_locations_authenticated_read on public.stock_locations;
drop policy if exists stock_locations_admin_insert on public.stock_locations;
drop policy if exists stock_balances_authenticated_read on public.stock_balances;
drop policy if exists stock_balances_admin_insert on public.stock_balances;
drop policy if exists stock_balances_admin_update on public.stock_balances;
drop policy if exists stock_movements_authenticated_read on public.stock_movements;
drop policy if exists stock_movements_admin_insert on public.stock_movements;
drop policy if exists stock_locations_member_read on public.stock_locations;
drop policy if exists stock_locations_admin_insert on public.stock_locations;
drop policy if exists stock_balances_member_read on public.stock_balances;
drop policy if exists stock_balances_authorized_insert on public.stock_balances;
drop policy if exists stock_balances_authorized_update on public.stock_balances;
drop policy if exists stock_movements_member_read on public.stock_movements;
drop policy if exists stock_movements_authorized_insert on public.stock_movements;
create policy stock_locations_member_read on public.stock_locations for select to authenticated
  using (public.is_org_member(organization_id));
create policy stock_locations_admin_insert on public.stock_locations for insert to authenticated
  with check (public.has_org_role(organization_id, array['owner','admin','staff']));
create policy stock_balances_member_read on public.stock_balances for select to authenticated
  using (public.is_org_member(organization_id));
create policy stock_balances_authorized_insert on public.stock_balances for insert to authenticated
  with check (public.has_org_role(organization_id, array['owner','admin','staff']));
create policy stock_balances_authorized_update on public.stock_balances for update to authenticated
  using (public.has_org_role(organization_id, array['owner','admin','staff']))
  with check (public.has_org_role(organization_id, array['owner','admin','staff']));
create policy stock_movements_member_read on public.stock_movements for select to authenticated
  using (public.is_org_member(organization_id));
create policy stock_movements_authorized_insert on public.stock_movements for insert to authenticated
  with check (public.has_org_role(organization_id, array['owner','admin','staff']));
create policy purchase_batches_member_read on public.purchase_batches for select to authenticated
  using (public.is_org_member(organization_id));

grant select, insert on public.stock_locations to authenticated;
grant select, insert, update on public.stock_balances to authenticated;
grant select, insert on public.stock_movements to authenticated;
grant select on public.purchase_batches to authenticated;
revoke all on public.stock_locations, public.stock_balances, public.stock_movements, public.purchase_batches from anon;
revoke insert, update, delete on public.purchase_batches from authenticated;

-- ---------------------------------------------------------------------------
-- 3. Canonical organization-aware RPCs.
-- ---------------------------------------------------------------------------
drop function if exists public.apply_stock_adjustments(uuid, jsonb, text);
create or replace function public.apply_stock_adjustments(
  p_organization_id uuid, p_request_id uuid, p_adjustments jsonb, p_reason text
)
returns table(product_id uuid, location_id uuid, quantity_before numeric, quantity_after numeric, total_product_quantity numeric)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_item record; v_before numeric; v_after numeric; v_delta numeric; v_total numeric;
  v_type text; v_exists boolean; v_unassigned_id uuid; v_source_before numeric; v_existing jsonb;
begin
  if (select auth.uid()) is null or not public.has_org_role(p_organization_id, array['owner','admin','staff']) then
    raise exception 'Organization write access required' using errcode='42501';
  end if;
  if p_request_id is null or p_organization_id is null or p_reason is null or length(trim(p_reason))=0 then
    raise exception 'Organization, request and reason are required' using errcode='22023';
  end if;
  if jsonb_typeof(p_adjustments) is distinct from 'array' or jsonb_array_length(p_adjustments)=0 then
    raise exception 'Provide at least one adjustment' using errcode='22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_adjustments) as x(product_id uuid, location_id uuid, mode text, quantity numeric) group by x.product_id having count(*)>1) then
    raise exception 'A product can appear only once in a stock request' using errcode='22023';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_adjustments) as x(product_id uuid, location_id uuid, mode text, quantity numeric)
             where x.product_id is null or x.location_id is null or x.mode is null or x.quantity is null) then
    raise exception 'Adjustment product, location, mode and quantity are required' using errcode='22023';
  end if;
  insert into public.stock_adjustment_requests(organization_id,request_id,adjustments,reason,created_by)
    values (p_organization_id,p_request_id,p_adjustments,trim(p_reason),(select auth.uid()))
    on conflict (organization_id,request_id) do nothing;
  select adjustments into v_existing from public.stock_adjustment_requests where organization_id=p_organization_id and request_id=p_request_id;
  if v_existing is distinct from p_adjustments then
    raise exception 'Request ID already used with different stock adjustments' using errcode='22023';
  end if;
  if exists (select 1 from public.stock_movements where organization_id=p_organization_id and request_id=p_request_id) then
    return query select m.product_id,m.location_id,m.quantity_before,m.quantity_after,p.quantity
      from public.stock_movements m join public.products p on p.organization_id=m.organization_id and p.id=m.product_id
      where m.organization_id=p_organization_id and m.request_id=p_request_id and m.movement_type <> 'reconciliation'
      order by m.created_at;
    return;
  end if;
  for v_item in select * from jsonb_to_recordset(p_adjustments) as x(product_id uuid, location_id uuid, mode text, quantity numeric) loop
    if v_item.product_id is null or v_item.location_id is null or v_item.mode is null or v_item.mode not in ('add','set','reconcile') or v_item.quantity is null or v_item.quantity::text in ('NaN','Infinity','-Infinity') or v_item.quantity < 0 or (v_item.mode='add' and v_item.quantity=0) then
      raise exception 'Invalid stock adjustment input' using errcode='22023';
    end if;
    select exists(select 1 from public.stock_movements m where m.organization_id=p_organization_id and m.request_id=p_request_id and m.product_id=v_item.product_id) into v_exists;
    if v_exists then continue; end if;
    perform 1 from public.products p where p.organization_id=p_organization_id and p.id=v_item.product_id for update;
    if not found then raise exception 'Product not found in this organization' using errcode='P0002'; end if;
    perform 1 from public.stock_locations l where l.organization_id=p_organization_id and l.id=v_item.location_id;
    if not found then raise exception 'Stock location not found in this organization' using errcode='P0002'; end if;
    insert into public.stock_balances(organization_id,product_id,location_id,quantity) values(p_organization_id,v_item.product_id,v_item.location_id,0) on conflict do nothing;
    select b.quantity into v_before from public.stock_balances b where b.organization_id=p_organization_id and b.product_id=v_item.product_id and b.location_id=v_item.location_id for update;
    if v_item.mode='add' then v_after:=v_before+v_item.quantity; v_type:='add'; else v_after:=v_item.quantity; v_type:=case when v_item.mode='set' then 'set' else 'reconciliation' end; end if;
    v_delta:=v_after-v_before;
    if v_item.mode='reconcile' and v_delta>0 then
      select l.id into v_unassigned_id from public.stock_locations l where l.organization_id=p_organization_id and l.name='Unassigned';
      if v_unassigned_id is not null and v_unassigned_id<>v_item.location_id then
        insert into public.stock_balances(organization_id,product_id,location_id,quantity) values(p_organization_id,v_item.product_id,v_unassigned_id,0) on conflict do nothing;
        select b.quantity into v_source_before from public.stock_balances b where b.organization_id=p_organization_id and b.product_id=v_item.product_id and b.location_id=v_unassigned_id for update;
        if least(v_delta,v_source_before)>0 then
          update public.stock_balances set quantity=v_source_before-least(v_delta,v_source_before),updated_at=now() where organization_id=p_organization_id and product_id=v_item.product_id and location_id=v_unassigned_id;
          insert into public.stock_movements(organization_id,product_id,location_id,movement_type,quantity_delta,quantity_before,quantity_after,reason,request_id) values(p_organization_id,v_item.product_id,v_unassigned_id,'reconciliation',-least(v_delta,v_source_before),v_source_before,v_source_before-least(v_delta,v_source_before),trim(p_reason)||' (moved from Unassigned)',p_request_id);
        end if;
      end if;
    end if;
    update public.stock_balances set quantity=v_after,updated_at=now() where organization_id=p_organization_id and product_id=v_item.product_id and location_id=v_item.location_id;
    select coalesce(sum(quantity),0) into v_total from public.stock_balances where organization_id=p_organization_id and product_id=v_item.product_id;
    update public.products set quantity=v_total,updated_at=now() where organization_id=p_organization_id and id=v_item.product_id;
    insert into public.stock_movements(organization_id,product_id,location_id,movement_type,quantity_delta,quantity_before,quantity_after,reason,request_id) values(p_organization_id,v_item.product_id,v_item.location_id,v_type,v_delta,v_before,v_after,trim(p_reason),p_request_id);
    return query select v_item.product_id,v_item.location_id,v_before,v_after,v_total;
  end loop;
end;
$function$;

create or replace function public.record_purchase(
  p_organization_id uuid,p_request_id uuid,p_product_id uuid,p_quantity numeric,p_buy_price numeric default null,p_supplier_id uuid default null,p_purchase_date date default current_date,p_invoice_no text default null,p_batch_number text default null,p_manufacturing_date date default null,p_expiry_date date default null,p_note text default null
)
returns table(purchase_batch_id uuid,product_id uuid,stock_quantity numeric,replayed boolean)
language plpgsql security definer set search_path = ''
as $function$
declare v_batch_id uuid; v_existing public.purchase_batches%rowtype; v_stock numeric;
begin
  if (select auth.uid()) is null or not public.has_org_role(p_organization_id,array['owner','admin','staff']) then raise exception 'Organization write access required' using errcode='42501'; end if;
  if p_request_id is null or p_product_id is null or p_organization_id is null or p_quantity is null or p_quantity<=0 or p_quantity::text in ('NaN','Infinity','-Infinity') then raise exception 'Invalid purchase input' using errcode='22023'; end if;
  if p_buy_price is not null and (p_buy_price < 0 or p_buy_price::text in ('NaN','Infinity','-Infinity')) then raise exception 'Invalid purchase price' using errcode='22023'; end if;
  if p_manufacturing_date is not null and p_expiry_date is not null and p_expiry_date < p_manufacturing_date then raise exception 'Expiry date cannot precede manufacturing date' using errcode='22023'; end if;
  perform 1 from public.products where organization_id=p_organization_id and id=p_product_id;
  if not found then raise exception 'Product not found in this organization' using errcode='P0002'; end if;
  if p_supplier_id is not null and not exists(select 1 from public.suppliers where organization_id=p_organization_id and id=p_supplier_id) then raise exception 'Supplier not found in this organization' using errcode='P0002'; end if;
  insert into public.purchase_batches(organization_id,product_id,supplier_id,quantity,buy_price,purchase_date,invoice_no,batch_number,manufacturing_date,expiry_date,note,request_id) values(p_organization_id,p_product_id,p_supplier_id,p_quantity,p_buy_price,p_purchase_date,p_invoice_no,p_batch_number,p_manufacturing_date,p_expiry_date,p_note,p_request_id) on conflict (organization_id,request_id) where request_id is not null do nothing returning id into v_batch_id;
  if v_batch_id is null then
    select * into v_existing from public.purchase_batches where organization_id=p_organization_id and request_id=p_request_id;
    if not found then raise exception 'Unable to resolve purchase request'; end if;
    if v_existing.product_id is distinct from p_product_id or v_existing.supplier_id is distinct from p_supplier_id or v_existing.quantity is distinct from p_quantity or v_existing.buy_price is distinct from p_buy_price or v_existing.purchase_date is distinct from p_purchase_date or v_existing.invoice_no is distinct from p_invoice_no or v_existing.batch_number is distinct from p_batch_number or v_existing.manufacturing_date is distinct from p_manufacturing_date or v_existing.expiry_date is distinct from p_expiry_date or v_existing.note is distinct from p_note then
      raise exception 'Request ID already used with different purchase details' using errcode='22023';
    end if;
    select quantity into v_stock from public.products where organization_id=p_organization_id and id=p_product_id; return query select v_existing.id,v_existing.product_id,v_stock,true; return;
  end if;
  select quantity into v_stock from public.products where organization_id=p_organization_id and id=p_product_id;
  return query select v_batch_id,p_product_id,v_stock,false;
end;
$function$;

drop function if exists public.record_purchase(uuid, uuid, numeric, numeric, uuid, date, text, text, date, date, text);

revoke all on function public.apply_stock_adjustments(uuid,jsonb,text) from public,anon;
revoke all on function public.record_purchase(uuid,uuid,numeric,numeric,uuid,date,text,text,date,date,text) from public,anon;
grant execute on function public.apply_stock_adjustments(uuid,uuid,jsonb,text) to authenticated;
grant execute on function public.record_purchase(uuid,uuid,uuid,numeric,numeric,uuid,date,text,text,date,date,text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Stock audit tables and lifecycle RPCs.
-- ---------------------------------------------------------------------------
create table if not exists public.stock_audits (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id), location_id uuid not null, reference text not null, blind_counting boolean not null default false, status text not null default 'DRAFT' check (status in ('DRAFT','COUNTING','REVIEW','APPROVED','COMPLETED','CANCELLED')), created_by uuid not null references auth.users(id), approved_by uuid references auth.users(id), created_at timestamptz not null default now(), counting_completed_at timestamptz, approved_at timestamptz, completed_at timestamptz, cancelled_at timestamptz, cancel_reason text, unique(organization_id,reference), foreign key (organization_id,location_id) references public.stock_locations(organization_id,id)
);
create unique index if not exists stock_audits_organization_id_id_uidx on public.stock_audits (organization_id,id);
create table if not exists public.stock_audit_items (
  id uuid primary key default gen_random_uuid(), audit_id uuid not null references public.stock_audits(id) on delete cascade, organization_id uuid not null, product_id uuid not null, expected_quantity numeric not null default 0, counted_quantity numeric, counted_by uuid references auth.users(id), counted_at timestamptz, variance numeric generated always as (coalesce(counted_quantity,0)-expected_quantity) stored, unique(audit_id,product_id), foreign key (organization_id,product_id) references public.products(organization_id,id), foreign key (organization_id,audit_id) references public.stock_audits(organization_id,id)
);
create index if not exists stock_audits_org_created_idx on public.stock_audits(organization_id,created_at desc);
create index if not exists stock_audit_items_audit_idx on public.stock_audit_items(audit_id);
alter table public.stock_audits enable row level security;
alter table public.stock_audit_items enable row level security;
revoke all on public.stock_audits, public.stock_audit_items from public, anon, authenticated;
revoke insert, update, delete on public.stock_audits, public.stock_audit_items from authenticated;
grant select on public.stock_audits to authenticated;
drop policy if exists stock_audits_member_read on public.stock_audits;
drop policy if exists stock_audit_items_member_read on public.stock_audit_items;
drop policy if exists stock_audits_authorized_insert on public.stock_audits;
drop policy if exists stock_audit_items_authorized_insert on public.stock_audit_items;
drop policy if exists stock_audits_authorized_update on public.stock_audits;
drop policy if exists stock_audit_items_authorized_update on public.stock_audit_items;
create policy stock_audits_member_read on public.stock_audits for select to authenticated using (public.is_org_member(organization_id));
create policy stock_audit_items_member_read on public.stock_audit_items for select to authenticated using (public.is_org_member(organization_id));

create or replace function public.create_stock_audit(p_organization_id uuid,p_location_id uuid,p_reference text,p_blind_counting boolean default false,p_product_ids jsonb default null)
returns public.stock_audits language plpgsql security definer set search_path=''
as $function$
declare v_audit public.stock_audits; v_product uuid;
begin
  if not public.has_org_role(p_organization_id,array['owner','admin','staff']) then raise exception 'Audit access required' using errcode='42501'; end if;
  if p_reference is null or length(trim(p_reference))=0 then raise exception 'Audit reference is required' using errcode='22023'; end if;
  if p_product_ids is not null and jsonb_typeof(p_product_ids) is distinct from 'array' then raise exception 'Product IDs must be a JSON array' using errcode='22023'; end if;
  if p_product_ids is not null and jsonb_array_length(p_product_ids)=0 then raise exception 'An audit must contain at least one product' using errcode='22023'; end if;
  if p_product_ids is not null and exists(select 1 from jsonb_array_elements_text(p_product_ids) group by value having count(*) > 1) then raise exception 'Duplicate product IDs are not allowed' using errcode='22023'; end if;
  if not exists(select 1 from public.stock_locations where organization_id=p_organization_id and id=p_location_id) then raise exception 'Location not found in this organization' using errcode='P0002'; end if;
  insert into public.stock_audits(organization_id,location_id,reference,blind_counting,created_by) values(p_organization_id,p_location_id,trim(p_reference),p_blind_counting,(select auth.uid())) returning * into v_audit;
  if p_product_ids is null then
    insert into public.stock_audit_items(audit_id,organization_id,product_id,expected_quantity) select v_audit.id,p_organization_id,p.id,coalesce((select quantity from public.stock_balances where organization_id=p_organization_id and product_id=p.id and location_id=p_location_id),0) from public.products p where p.organization_id=p_organization_id;
  else
    for v_product in select value::uuid from jsonb_array_elements_text(p_product_ids) loop
      if not exists(select 1 from public.products where organization_id=p_organization_id and id=v_product) then raise exception 'Product is not in this organization' using errcode='P0002'; end if;
      insert into public.stock_audit_items(audit_id,organization_id,product_id,expected_quantity) values(v_audit.id,p_organization_id,v_product,coalesce((select quantity from public.stock_balances where organization_id=p_organization_id and product_id=v_product and location_id=p_location_id),0));
    end loop;
  end if;
  if not exists(select 1 from public.stock_audit_items where audit_id=v_audit.id) then raise exception 'An audit must contain at least one product' using errcode='22023'; end if;
  return v_audit;
end;
$function$;

create or replace function public.save_stock_audit_counts(p_organization_id uuid,p_audit_id uuid,p_counts jsonb)
returns public.stock_audits language plpgsql security definer set search_path=''
as $function$
declare v_audit public.stock_audits; v_item record;
begin
  select * into v_audit from public.stock_audits where id=p_audit_id and organization_id=p_organization_id for update;
  if v_audit.id is null or not public.has_org_role(p_organization_id,array['owner','admin','staff']) then raise exception 'Audit access denied' using errcode='42501'; end if;
  if jsonb_typeof(p_counts) is distinct from 'array' then raise exception 'Counts must be a JSON array' using errcode='22023'; end if;
  if exists(select 1 from jsonb_to_recordset(p_counts) as x(product_id uuid,counted_quantity numeric) group by product_id having count(*) > 1) then raise exception 'Duplicate product counts are not allowed' using errcode='22023'; end if;
  if exists(select 1 from jsonb_to_recordset(p_counts) as x(product_id uuid,counted_quantity numeric) where not exists(select 1 from public.stock_audit_items i where i.audit_id=p_audit_id and i.organization_id=p_organization_id and i.product_id=x.product_id)) then raise exception 'Count contains an unknown product' using errcode='22023'; end if;
  if v_audit.status not in ('DRAFT','COUNTING') then raise exception 'Audit is no longer editable' using errcode='55000'; end if;
  for v_item in select * from jsonb_to_recordset(p_counts) as x(product_id uuid,counted_quantity numeric) loop
    if v_item.counted_quantity is null or v_item.counted_quantity<0 then raise exception 'Counted quantities must be non-negative' using errcode='22023'; end if;
    update public.stock_audit_items set counted_quantity=v_item.counted_quantity,counted_by=(select auth.uid()),counted_at=now() where audit_id=p_audit_id and organization_id=p_organization_id and product_id=v_item.product_id;
  end loop;
  update public.stock_audits set status='COUNTING' where id=p_audit_id returning * into v_audit;
  return v_audit;
end;
$function$;

create or replace function public.submit_stock_audit_for_review(p_organization_id uuid,p_audit_id uuid)
returns public.stock_audits language plpgsql security definer set search_path=''
as $function$
declare v_audit public.stock_audits;
begin
  select * into v_audit from public.stock_audits where id=p_audit_id and organization_id=p_organization_id for update;
  if v_audit.id is null or not public.has_org_role(p_organization_id,array['owner','admin','staff']) then raise exception 'Audit access denied' using errcode='42501'; end if;
  if v_audit.status not in ('DRAFT','COUNTING') then raise exception 'Audit is not counting' using errcode='55000'; end if;
  if exists(select 1 from public.stock_audit_items where audit_id=p_audit_id and counted_quantity is null) then raise exception 'All audit items must be counted before review' using errcode='22023'; end if;
  update public.stock_audits set status='REVIEW',counting_completed_at=coalesce(counting_completed_at,now()) where id=p_audit_id returning * into v_audit;
  return v_audit;
end;
$function$;

create or replace function public.approve_stock_audit(p_organization_id uuid,p_audit_id uuid)
returns public.stock_audits language plpgsql security definer set search_path=''
as $function$
declare v_audit public.stock_audits;
begin
  select * into v_audit from public.stock_audits where id=p_audit_id and organization_id=p_organization_id for update;
  if v_audit.id is null or not public.has_org_role(p_organization_id,array['owner','admin']) then raise exception 'Owner or admin approval required' using errcode='42501'; end if;
  if v_audit.status <> 'REVIEW' then raise exception 'Audit is not awaiting approval' using errcode='55000'; end if;
  update public.stock_audits set status='APPROVED',approved_by=(select auth.uid()),approved_at=now() where id=p_audit_id returning * into v_audit;
  return v_audit;
end;
$function$;

create or replace function public.reconcile_stock_audit(p_organization_id uuid,p_audit_id uuid)
returns public.stock_audits language plpgsql security definer set search_path=''
as $function$
declare v_audit public.stock_audits; v_adjustments jsonb;
begin
  select * into v_audit from public.stock_audits where id=p_audit_id and organization_id=p_organization_id for update;
  if v_audit.id is null or not public.has_org_role(p_organization_id,array['owner','admin']) then raise exception 'Owner or admin reconciliation required' using errcode='42501'; end if;
  if v_audit.status='COMPLETED' then return v_audit; end if;
  if v_audit.status <> 'APPROVED' then raise exception 'Audit is not approved' using errcode='55000'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('product_id',i.product_id,'location_id',v_audit.location_id,'mode','reconcile','quantity',coalesce(b.quantity,0)+i.variance)) filter (where i.variance<>0),'[]'::jsonb) into v_adjustments
  from public.stock_audit_items i left join public.stock_balances b on b.organization_id=p_organization_id and b.product_id=i.product_id and b.location_id=v_audit.location_id where i.audit_id=p_audit_id;
  if jsonb_array_length(v_adjustments) > 0 then
    perform 1 from public.apply_stock_adjustments(p_organization_id,p_audit_id,v_adjustments,'Stock audit '||v_audit.reference);
  end if;
  update public.stock_audits set status='COMPLETED',completed_at=now() where id=p_audit_id returning * into v_audit;
  return v_audit;
end;
$function$;

create or replace function public.cancel_stock_audit(p_organization_id uuid,p_audit_id uuid,p_reason text default null)
returns public.stock_audits language plpgsql security definer set search_path=''
as $function$
declare v_audit public.stock_audits;
begin
  select * into v_audit from public.stock_audits where id=p_audit_id and organization_id=p_organization_id for update;
  if v_audit.id is null or not public.has_org_role(p_organization_id,array['owner','admin','staff']) then raise exception 'Audit access denied' using errcode='42501'; end if;
  if v_audit.status not in ('DRAFT','COUNTING','REVIEW') then raise exception 'Audit can no longer be cancelled' using errcode='55000'; end if;
  update public.stock_audits set status='CANCELLED',cancelled_at=now(),cancel_reason=nullif(trim(p_reason),'') where id=p_audit_id returning * into v_audit;
  return v_audit;
end;
$function$;

create or replace function public.get_stock_audit_items(p_organization_id uuid,p_audit_id uuid)
returns table(id uuid, product_id uuid, product_name text, unit text, counted_quantity numeric, expected_quantity numeric, variance numeric, counted_by uuid, counted_at timestamptz)
language plpgsql security definer set search_path=''
as $function$
declare v_status text; v_blind boolean;
begin
  if not public.has_org_role(p_organization_id,array['owner','admin','staff']) then raise exception 'Audit access denied' using errcode='42501'; end if;
  select status,blind_counting into v_status,v_blind from public.stock_audits where id=p_audit_id and organization_id=p_organization_id;
  if v_status is null then raise exception 'Audit not found' using errcode='P0002'; end if;
  return query select i.id,i.product_id,p.name,p.unit,i.counted_quantity,
    case when v_blind and not public.has_org_role(p_organization_id,array['owner','admin']) and v_status in ('DRAFT','COUNTING') then null else i.expected_quantity end,
    case when v_blind and not public.has_org_role(p_organization_id,array['owner','admin']) and v_status in ('DRAFT','COUNTING') then null else i.variance end,
    i.counted_by,i.counted_at
  from public.stock_audit_items i join public.products p on p.organization_id=i.organization_id and p.id=i.product_id
  where i.organization_id=p_organization_id and i.audit_id=p_audit_id order by p.name;
end;
$function$;

revoke all on function public.create_stock_audit(uuid,uuid,text,boolean,jsonb),public.save_stock_audit_counts(uuid,uuid,jsonb),public.submit_stock_audit_for_review(uuid,uuid),public.approve_stock_audit(uuid,uuid),public.reconcile_stock_audit(uuid,uuid),public.cancel_stock_audit(uuid,uuid,text),public.get_stock_audit_items(uuid,uuid) from public,anon;
grant execute on function public.create_stock_audit(uuid,uuid,text,boolean,jsonb),public.save_stock_audit_counts(uuid,uuid,jsonb),public.submit_stock_audit_for_review(uuid,uuid),public.approve_stock_audit(uuid,uuid),public.reconcile_stock_audit(uuid,uuid),public.cancel_stock_audit(uuid,uuid,text),public.get_stock_audit_items(uuid,uuid) to authenticated;
