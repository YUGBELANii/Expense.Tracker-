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

-- Business type is a one-time setup decision. Enforce this in the database,
-- not only by hiding the selector in the browser.
CREATE OR REPLACE FUNCTION public.guard_organization_business_type()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.business_setup_completed IS TRUE
     AND (
       NEW.business_type IS DISTINCT FROM OLD.business_type
       OR NEW.business_setup_completed IS DISTINCT FROM TRUE
     ) THEN
    RAISE EXCEPTION 'Business type is locked after initial setup. Contact platform support for a reviewed change.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS organizations_guard_business_type ON public.organizations;
CREATE TRIGGER organizations_guard_business_type
BEFORE UPDATE OF business_type, business_setup_completed
ON public.organizations
FOR EACH ROW
EXECUTE FUNCTION public.guard_organization_business_type();
