-- Fix PL/pgSQL output-column ambiguity in stock adjustments.
-- Qualify stock_balances columns because product_id is also a RETURNS TABLE output variable.
CREATE OR REPLACE FUNCTION public.apply_stock_adjustments(
  p_organization_id uuid,
  p_request_id uuid,
  p_adjustments jsonb,
  p_reason text
)
RETURNS TABLE(product_id uuid, location_id uuid, quantity_before numeric, quantity_after numeric, total_product_quantity numeric)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_item record; v_before numeric; v_after numeric; v_delta numeric; v_total numeric;
  v_type text; v_exists boolean; v_unassigned_id uuid; v_source_before numeric;
  v_existing jsonb; v_existing_reason text;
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
  select r.adjustments, r.reason into v_existing, v_existing_reason
  from public.stock_adjustment_requests r
  where r.organization_id=p_organization_id and r.request_id=p_request_id;
  if v_existing is distinct from p_adjustments or v_existing_reason is distinct from trim(p_reason) then
    raise exception 'Request ID already used with different stock adjustments' using errcode='22023';
  end if;

  if exists (select 1 from public.stock_movements m where m.organization_id=p_organization_id and m.request_id=p_request_id) then
    return query
      select m.product_id,m.location_id,m.quantity_before,m.quantity_after,p.quantity
      from public.stock_movements m
      join public.products p on p.organization_id=m.organization_id and p.id=m.product_id
      where m.organization_id=p_organization_id and m.request_id=p_request_id
      order by m.created_at;
    return;
  end if;

  for v_item in
    select x.product_id,x.location_id,x.mode,x.quantity
    from jsonb_to_recordset(p_adjustments) as x(product_id uuid, location_id uuid, mode text, quantity numeric)
  loop
    if v_item.product_id is null or v_item.location_id is null or v_item.mode is null
      or v_item.mode not in ('add','set','reconcile') or v_item.quantity is null
      or v_item.quantity::text in ('NaN','Infinity','-Infinity') or v_item.quantity < 0
      or (v_item.mode='add' and v_item.quantity=0) then
      raise exception 'Invalid stock adjustment input' using errcode='22023';
    end if;

    select exists(select 1 from public.stock_movements m
      where m.organization_id=p_organization_id and m.request_id=p_request_id and m.product_id=v_item.product_id)
      into v_exists;
    if v_exists then continue; end if;

    perform 1 from public.products p
    where p.organization_id=p_organization_id and p.id=v_item.product_id for update;
    if not found then raise exception 'Product not found in this organization' using errcode='P0002'; end if;

    perform 1 from public.stock_locations l
    where l.organization_id=p_organization_id and l.id=v_item.location_id;
    if not found then raise exception 'Stock location not found in this organization' using errcode='P0002'; end if;

    insert into public.stock_balances(organization_id,product_id,location_id,quantity)
      values(p_organization_id,v_item.product_id,v_item.location_id,0) on conflict do nothing;
    select b.quantity into v_before from public.stock_balances b
    where b.organization_id=p_organization_id and b.product_id=v_item.product_id and b.location_id=v_item.location_id for update;

    if v_item.mode='add' then
      v_after:=v_before+v_item.quantity; v_type:='add';
    else
      v_after:=v_item.quantity; v_type:=case when v_item.mode='set' then 'set' else 'reconciliation' end;
    end if;
    v_delta:=v_after-v_before;

    if v_item.mode='reconcile' and v_delta>0 then
      select l.id into v_unassigned_id from public.stock_locations l
      where l.organization_id=p_organization_id and l.name='Unassigned';
      if v_unassigned_id is not null and v_unassigned_id<>v_item.location_id then
        insert into public.stock_balances(organization_id,product_id,location_id,quantity)
          values(p_organization_id,v_item.product_id,v_unassigned_id,0) on conflict do nothing;
        select b.quantity into v_source_before from public.stock_balances b
        where b.organization_id=p_organization_id and b.product_id=v_item.product_id and b.location_id=v_unassigned_id for update;
        if least(v_delta,v_source_before)>0 then
          update public.stock_balances as sb
          set quantity=v_source_before-least(v_delta,v_source_before),updated_at=now()
          where sb.organization_id=p_organization_id and sb.product_id=v_item.product_id and sb.location_id=v_unassigned_id;
          insert into public.stock_movements(organization_id,product_id,location_id,movement_type,quantity_delta,quantity_before,quantity_after,reason,request_id)
          values(p_organization_id,v_item.product_id,v_unassigned_id,'reconciliation',-least(v_delta,v_source_before),v_source_before,
            v_source_before-least(v_delta,v_source_before),trim(p_reason)||' (moved from Unassigned)',p_request_id);
        end if;
      end if;
    end if;

    update public.stock_balances as sb
    set quantity=v_after,updated_at=now()
    where sb.organization_id=p_organization_id and sb.product_id=v_item.product_id and sb.location_id=v_item.location_id;

    select coalesce(sum(sb.quantity),0) into v_total
    from public.stock_balances sb
    where sb.organization_id=p_organization_id and sb.product_id=v_item.product_id;

    update public.products as pr
    set quantity=v_total,updated_at=now()
    where pr.organization_id=p_organization_id and pr.id=v_item.product_id;

    insert into public.stock_movements(organization_id,product_id,location_id,movement_type,quantity_delta,quantity_before,quantity_after,reason,request_id)
    values(p_organization_id,v_item.product_id,v_item.location_id,v_type,v_delta,v_before,v_after,trim(p_reason),p_request_id);

    return query select v_item.product_id,v_item.location_id,v_before,v_after,v_total;
  end loop;
end;
$function$;
