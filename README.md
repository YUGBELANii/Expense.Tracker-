# Commercial Inventory

A multi-organization inventory application built with React and Supabase.

## Features
- Email/password authentication
- Organization membership and role-aware access
- Product catalogue
- Supplier directory
- Purchase batch history
- Location-based stock balances and auditable stock adjustments

## Local setup
1. Copy `.env.example` to `.env.local`.
2. Set `REACT_APP_SUPABASE_URL` and `REACT_APP_SUPABASE_PUBLISHABLE_KEY` from the Supabase project settings.
3. Run `npm install` and `npm start`.

Never put a Supabase secret/service-role key in frontend environment variables. The publishable key is intended for browser clients; Row Level Security is the actual authorization boundary.

## Current database
Project: `assvqqaktpvdchqnwvka` (Mumbai region).

The database uses `organizations` and `organization_members` for tenant isolation. Every business record is scoped with `organization_id`. The initial workspace is `Commercial Inventory`.

## Notes
Purchase recording is a history operation and intentionally does not alter stock. Use Stock control to record received inventory or reconcile physical counts.
