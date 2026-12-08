-- Counter sales and immutable invoice snapshots.
-- Additive only: existing inventory, purchase history and stock audit records remain untouched.

create table if not exists public.organization_invoice_counters (
  organization_id uuid primary key references public.organizations(id) on delete restrict,
  last_number bigint not null default 0 check (last_number >= 0)
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  request_id uuid not null,
  invoice_number text not null,
  channel text not null default 'counter' check (channel in ('counter','storefront')),
  status text not null default 'completed' check (status in ('completed','cancelled','refunded')),
  customer_name text,
  customer_phone text,
  payment_method text not null check (payment_method in ('cash','upi','card','bank_transfer','other')),
  subtotal numeric(14,2) not null check (subtotal >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  total_amount numeric(14,2) not null check (total_amount >= 0),
  invoice_snapshot jsonb not null,
  request_payload jsonb not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (organization_id, request_id),
  unique (organization_id, invoice_number),
  unique (organization_id, id)
);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  sale_id uuid not null,
  product_id uuid not null,
  product_name text not null,
  unit text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  created_at timestamptz not null default now(),
  constraint sale_items_sale_org_fk foreign key (organization_id, sale_id)
    references public.sales(organization_id, id) on delete restrict,
  constraint sale_items_product_org_fk foreign key (organization_id, product_id)
    references public.products(organization_id, id) on delete restrict
);

alter table public.stock_movements
  drop constraint if exists stock_movements_movement_type_check;
alter table public.stock_movements
  add constraint stock_movements_movement_type_check
  check (movement_type = any (array['opening','add','set','reconciliation','sale']::text[]));

create index if not exists sales_org_created_idx
  on public.sales (organization_id, created_at desc);
create index if not exists sale_items_org_sale_idx
  on public.sale_items (organization_id, sale_id);
create index if not exists sale_items_org_product_idx
  on public.sale_items (organization_id, product_id);

alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.organization_invoice_counters enable row level security;

drop policy if exists sales_member_read on public.sales;
create policy sales_member_read on public.sales
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists sale_items_member_read on public.sale_items;
create policy sale_items_member_read on public.sale_items
  for select to authenticated
  using (public.is_org_member(organization_id));

revoke all on public.organization_invoice_counters from public, anon, authenticated;
revoke all on public.sales, public.sale_items from anon;
grant select on public.sales, public.sale_items to authenticated;
revoke insert, update, delete on public.sales, public.sale_items from authenticated;

create or replace function public.create_counter_sale(
  p_organization_id uuid,
  p_request_id uuid,
  p_items jsonb,
  p_payment_method text,
  p_customer_name text default null,
  p_customer_phone text default null,
  p_discount_amount numeric default 0
)
returns table(sale_id uuid, invoice_number text, total_amount numeric, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_item record;
  v_product public.products%rowtype;
  v_location_id uuid;
  v_sale_id uuid;
  v_invoice_number text;
  v_counter bigint;
  v_subtotal numeric(14,2) := 0;
  v_total numeric(14,2);
  v_line_total numeric(14,2);
  v_before numeric;
  v_after numeric;
  v_payload jsonb;
  v_existing public.sales%rowtype;
  v_lines jsonb := '[]'::jsonb;
  v_snapshot jsonb;
  v_business public.organizations%rowtype;
begin
  if (select auth.uid()) is null
    or not public.has_org_role(p_organization_id, array['owner','admin','staff']) then
    raise exception 'Organization write access required' using errcode='42501';
  end if;

  if p_organization_id is null or p_request_id is null
    or p_payment_method not in ('cash','upi','card','bank_transfer','other')
    or p_discount_amount is null or p_discount_amount < 0
    or p_discount_amount::text in ('NaN','Infinity','-Infinity')
    or p_discount_amount <> round(p_discount_amount, 2)
    or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(p_items) = 0 then
    raise exception 'Valid sale details and at least one item are required' using errcode='22023';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
    where x.product_id is null or x.quantity is null or x.quantity <= 0
      or x.quantity::text in ('NaN','Infinity','-Infinity')
      or x.quantity <> round(x.quantity, 3)
  ) or exists (
    select 1 from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
    group by x.product_id having count(*) > 1
  ) then
    raise exception 'Sale items must have unique products and positive quantities' using errcode='22023';
  end if;

  v_payload := jsonb_build_object(
    'items', p_items,
    'payment_method', p_payment_method,
    'customer_name', nullif(trim(coalesce(p_customer_name,'')), ''),
    'customer_phone', nullif(trim(coalesce(p_customer_phone,'')), ''),
    'discount_amount', p_discount_amount
  );

  select * into v_existing
  from public.sales
  where organization_id = p_organization_id and request_id = p_request_id;

  if found then
    if v_existing.request_payload is distinct from v_payload then
      raise exception 'Request ID already used for a different sale' using errcode='22023';
    end if;
    return query select v_existing.id, v_existing.invoice_number, v_existing.total_amount, true;
    return;
  end if;

  -- Lock products in a stable order to serialize competing sales and avoid deadlocks.
  for v_item in
    select x.product_id, x.quantity
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
    order by x.product_id
  loop
    select * into v_product
    from public.products p
    where p.organization_id = p_organization_id and p.id = v_item.product_id
    for update;

    if not found then
      raise exception 'A product was not found in this organization' using errcode='P0002';
    end if;

    if v_product.quantity < v_item.quantity then
      raise exception 'Insufficient stock for % (available %, requested %)',
        v_product.name, v_product.quantity, v_item.quantity using errcode='23514';
    end if;

    v_line_total := round(v_item.quantity * round(v_product.sell_price, 2), 2);
    v_subtotal := v_subtotal + v_line_total;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'name', v_product.name,
      'unit', v_product.unit,
      'quantity', v_item.quantity,
      'unit_price', round(v_product.sell_price, 2),
      'line_total', v_line_total
    ));
  end loop;

  if p_discount_amount > v_subtotal then
    raise exception 'Discount cannot exceed sale subtotal' using errcode='22023';
  end if;
  v_total := v_subtotal - p_discount_amount;

  select * into v_business from public.organizations where id = p_organization_id;
  if not found then
    raise exception 'Organization not found' using errcode='P0002';
  end if;

  insert into public.organization_invoice_counters(organization_id, last_number)
  values (p_organization_id, 0)
  on conflict (organization_id) do nothing;

  update public.organization_invoice_counters
  set last_number = last_number + 1
  where organization_id = p_organization_id
  returning last_number into v_counter;

  v_invoice_number := 'INV-' || to_char(now(), 'YYYY') || '-' || lpad(v_counter::text, 6, '0');
  v_sale_id := gen_random_uuid();

  v_snapshot := jsonb_build_object(
    'business', jsonb_build_object(
      'name', v_business.name,
      'email', v_business.contact_email,
      'phone', v_business.contact_phone,
      'address', v_business.address
    ),
    'invoice_number', v_invoice_number,
    'issued_at', now(),
    'customer', jsonb_build_object(
      'name', nullif(trim(coalesce(p_customer_name,'')), ''),
      'phone', nullif(trim(coalesce(p_customer_phone,'')), '')
    ),
    'items', v_lines,
    'subtotal', v_subtotal,
    'discount_amount', p_discount_amount,
    'total_amount', v_total,
    'payment_method', p_payment_method,
    'currency', 'INR'
  );

  insert into public.sales(
    id, organization_id, request_id, invoice_number, channel, status,
    customer_name, customer_phone, payment_method, subtotal, discount_amount,
    total_amount, invoice_snapshot, request_payload, created_by
  ) values (
    v_sale_id, p_organization_id, p_request_id, v_invoice_number, 'counter', 'completed',
    nullif(trim(coalesce(p_customer_name,'')), ''),
    nullif(trim(coalesce(p_customer_phone,'')), ''),
    p_payment_method, v_subtotal, p_discount_amount, v_total,
    v_snapshot, v_payload, (select auth.uid())
  );

  select l.id into v_location_id
  from public.stock_locations l
  where l.organization_id = p_organization_id and l.name = 'Inventory' and l.is_system = true;

  if v_location_id is null then
    raise exception 'Internal Inventory location is missing' using errcode='P0002';
  end if;

  for v_item in
    select x.product_id, x.quantity
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
    order by x.product_id
  loop
    select * into v_product
    from public.products p
    where p.organization_id = p_organization_id and p.id = v_item.product_id
    for update;

    insert into public.stock_balances(organization_id, product_id, location_id, quantity)
    values (p_organization_id, v_product.id, v_location_id, 0)
    on conflict do nothing;

    select b.quantity into v_before
    from public.stock_balances b
    where b.organization_id = p_organization_id
      and b.product_id = v_product.id and b.location_id = v_location_id
    for update;

    if v_before < v_item.quantity then
      raise exception 'Insufficient stock balance for %', v_product.name using errcode='23514';
    end if;

    v_after := v_before - v_item.quantity;

    update public.stock_balances
    set quantity = v_after, updated_at = now()
    where organization_id = p_organization_id
      and product_id = v_product.id and location_id = v_location_id;

    update public.products
    set quantity = v_after, updated_at = now()
    where organization_id = p_organization_id and id = v_product.id;

    insert into public.stock_movements(
      organization_id, product_id, location_id, movement_type,
      quantity_delta, quantity_before, quantity_after, reason, request_id
    ) values (
      p_organization_id, v_product.id, v_location_id, 'sale',
      -v_item.quantity, v_before, v_after, 'Counter sale ' || v_invoice_number, v_sale_id
    );

    insert into public.sale_items(
      organization_id, sale_id, product_id, product_name, unit,
      quantity, unit_price, line_total
    )
    select p_organization_id, v_sale_id, v_product.id, v_product.name, v_product.unit,
      v_item.quantity, round(v_product.sell_price, 2),
      round(v_item.quantity * round(v_product.sell_price, 2), 2);
  end loop;

  return query select v_sale_id, v_invoice_number, v_total, false;
end;
$function$;

revoke all on function public.create_counter_sale(uuid, uuid, jsonb, text, text, text, numeric) from public, anon;
grant execute on function public.create_counter_sale(uuid, uuid, jsonb, text, text, text, numeric) to authenticated;


-- Make the new RPC and tables visible to PostgREST immediately.
NOTIFY pgrst, 'reload schema';
