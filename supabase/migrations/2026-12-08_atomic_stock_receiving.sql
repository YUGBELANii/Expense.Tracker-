-- Atomic receiving workflow: a delivery creates its purchase record and stock movement
-- in the same transaction. If either operation fails, neither is committed.
create or replace function public.receive_stock(
  p_organization_id uuid,
  p_request_id uuid,
  p_product_id uuid,
  p_location_id uuid,
  p_quantity numeric,
  p_buy_price numeric default null,
  p_supplier_id uuid default null,
  p_purchase_date date default current_date,
  p_invoice_no text default null,
  p_batch_number text default null,
  p_manufacturing_date date default null,
  p_expiry_date date default null,
  p_note text default null
)
returns table(purchase_batch_id uuid, product_id uuid, stock_quantity numeric, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_location_id uuid;
  v_purchase record;
  v_stock numeric;
begin
  if (select auth.uid()) is null
     or not public.has_org_role(p_organization_id, array['owner','admin','staff']) then
    raise exception 'Organization write access required' using errcode = '42501';
  end if;

  if p_location_id is null then
    select id into v_location_id
    from public.stock_locations
    where organization_id = p_organization_id
    order by (name = 'Main Store') desc, is_system asc, created_at asc
    limit 1;

    if v_location_id is null then
      insert into public.stock_locations(organization_id, name, is_system)
      values (p_organization_id, 'Main Store', true)
      on conflict (organization_id, name) do update set name = excluded.name
      returning id into v_location_id;
    end if;
  else
    select id into v_location_id
    from public.stock_locations
    where organization_id = p_organization_id and id = p_location_id;

    if v_location_id is null then
      raise exception 'Stock location not found in this organization' using errcode = 'P0002';
    end if;
  end if;

  select * into v_purchase
  from public.record_purchase(
    p_organization_id,
    p_request_id,
    p_product_id,
    p_quantity,
    p_buy_price,
    p_supplier_id,
    p_purchase_date,
    p_invoice_no,
    p_batch_number,
    p_manufacturing_date,
    p_expiry_date,
    p_note
  );

  perform *
  from public.apply_stock_adjustments(
    p_organization_id,
    p_request_id,
    jsonb_build_array(jsonb_build_object(
      'product_id', p_product_id,
      'location_id', v_location_id,
      'mode', 'add',
      'quantity', p_quantity
    )),
    'Stock received against purchase'
  );

  select quantity into v_stock
  from public.products
  where organization_id = p_organization_id and id = p_product_id;

  return query
  select v_purchase.purchase_batch_id, p_product_id, v_stock, v_purchase.replayed;
end;
$function$;

revoke all on function public.receive_stock(uuid,uuid,uuid,uuid,numeric,numeric,uuid,date,text,text,date,date,text) from public, anon;
grant execute on function public.receive_stock(uuid,uuid,uuid,uuid,numeric,numeric,uuid,date,text,text,date,date,text) to authenticated;
