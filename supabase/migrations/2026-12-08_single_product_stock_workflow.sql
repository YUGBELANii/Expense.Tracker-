-- Simplify inventory operations to one organization-wide stock quantity per product.
-- A single internal location remains only to preserve the existing movement/audit schema.
-- Locations are no longer an operator-facing concept.

create or replace function public.ensure_inventory_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.stock_locations(organization_id, name, is_system)
  values (new.id, 'Inventory', true)
  on conflict (organization_id, name) do update set is_system = true;
  return new;
end;
$function$;

revoke all on function public.ensure_inventory_location() from public, anon, authenticated;

drop trigger if exists ensure_inventory_location_after_org_insert on public.organizations;
create trigger ensure_inventory_location_after_org_insert
after insert on public.organizations
for each row execute function public.ensure_inventory_location();

insert into public.stock_locations(organization_id, name, is_system)
select id, 'Inventory', true
from public.organizations
on conflict (organization_id, name) do update set is_system = true;

-- Preserve each product's total quantity while consolidating location balances
-- into the hidden Inventory ledger bucket. If no balance exists yet, use the
-- existing products.quantity value as the opening quantity.
with product_totals as (
  select
    p.organization_id,
    p.id as product_id,
    case
      when count(b.product_id) > 0 then coalesce(sum(b.quantity), 0)
      else p.quantity
    end as quantity
  from public.products p
  left join public.stock_balances b
    on b.organization_id = p.organization_id and b.product_id = p.id
  group by p.organization_id, p.id, p.quantity
)
insert into public.stock_balances(organization_id, product_id, location_id, quantity)
select t.organization_id, t.product_id, l.id, t.quantity
from product_totals t
join public.stock_locations l
  on l.organization_id = t.organization_id and l.name = 'Inventory'
on conflict (organization_id, product_id, location_id)
do update set quantity = excluded.quantity, updated_at = now();

-- Remove only redundant balance rows; movement and audit history are retained.
delete from public.stock_balances b
using public.stock_locations l
where l.id = b.location_id
  and l.organization_id = b.organization_id
  and l.name <> 'Inventory';

update public.products p
set quantity = coalesce((
  select sum(b.quantity)
  from public.stock_balances b
  where b.organization_id = p.organization_id
    and b.product_id = p.id
), 0),
updated_at = now();

-- The previous combined receive-stock endpoint is no longer part of the workflow.
-- Purchases are historical records; stock changes happen only in Product setup
-- or Stock Control.
revoke all on function public.receive_stock(uuid,uuid,uuid,uuid,numeric,numeric,uuid,date,text,text,date,date,text)
from public, anon, authenticated;
drop function if exists public.receive_stock(uuid,uuid,uuid,uuid,numeric,numeric,uuid,date,text,text,date,date,text);
