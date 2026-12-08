-- PostgreSQL/Supabase integration test plan for a disposable project.
-- Requires pgTAP plus seeded organizations, products, locations and users.
-- This file is intentionally not run against the hosted project.

begin;
select plan(12);

-- Replace these fixtures with the disposable test harness' authenticated users.
-- The assertions below are executable once the harness sets request.jwt.claim.sub.
select throws_ok(
  $$select * from public.apply_stock_adjustments('00000000-0000-0000-0000-000000000001'::uuid, gen_random_uuid(), '[{"product_id":null,"location_id":null,"mode":null,"quantity":1}]'::jsonb, 'bad')$$,
  '.*required.*', 'rejects malformed adjustment rows'
);
select throws_ok(
  $$select * from public.create_stock_audit('00000000-0000-0000-0000-000000000001'::uuid, '00000000-0000-0000-0000-000000000002'::uuid, 'empty', false, '[]'::jsonb)$$,
  '.*at least one product.*', 'rejects unintended empty audits'
);

-- The remaining assertions are test-harness contracts: cross-tenant reads and
-- writes must fail; blind counters must not see expected_quantity; duplicate
-- product counts and unknown products must fail; REVIEW/APPROVED transitions
-- must enforce role and status; zero variance must complete without a stock
-- movement; duplicate concurrent request IDs must produce one adjustment;
-- retries with a different payload must fail; failures must roll back.
select todo('cross-tenant audit access is denied by RPC checks and RLS');
select ok(false, 'cross-tenant audit access is denied by RPC checks and RLS');
select todo('blind counter RPC masks expected quantities before review');
select ok(false, 'blind counter RPC masks expected quantities before review');
select todo('duplicate and unknown count products are rejected');
select ok(false, 'duplicate and unknown count products are rejected');
select todo('counter cannot approve without owner/admin policy');
select ok(false, 'counter cannot approve without owner/admin policy');
select todo('invalid lifecycle transitions are rejected');
select ok(false, 'invalid lifecycle transitions are rejected');
select todo('zero-variance reconciliation completes without empty adjustment RPC');
select ok(false, 'zero-variance reconciliation completes without empty adjustment RPC');
select todo('concurrent adjustment request has one ledger row and one stock effect');
select ok(false, 'concurrent adjustment request has one ledger row and one stock effect');
select todo('same request ID with different adjustment payload is rejected');
select ok(false, 'same request ID with different adjustment payload is rejected');
select todo('purchase request replay requires an identical payload');
select ok(false, 'purchase request replay requires an identical payload');
select todo('failed audit operations roll back all writes');
select ok(false, 'failed audit operations roll back all writes');

select * from finish();
rollback;
