-- Extend organization business information without changing existing records.
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS gstin text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS state text,
  ADD COLUMN IF NOT EXISTS pincode text,
  ADD COLUMN IF NOT EXISTS currency_code text NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS financial_year_start smallint NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS invoice_prefix text NOT NULL DEFAULT 'INV-';

ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_currency_code_check
    CHECK (currency_code ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT organizations_financial_year_start_check
    CHECK (financial_year_start BETWEEN 1 AND 12),
  ADD CONSTRAINT organizations_invoice_prefix_check
    CHECK (length(invoice_prefix) BETWEEN 1 AND 12);
