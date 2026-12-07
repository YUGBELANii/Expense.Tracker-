-- Optional product barcodes with tenant-scoped uniqueness.
-- Review and apply through the normal migration process; this file is not applied by this change.

alter table public.products
  add column if not exists barcode text;

create unique index if not exists products_organization_barcode_uidx
  on public.products (organization_id, barcode)
  where barcode is not null and length(btrim(barcode)) > 0;

comment on column public.products.barcode is
  'Optional manual, scanned, or internally generated Code 128 value; unique within an organization when present.';
