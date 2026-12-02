-- TASK 3.4 / 3.6 follow-up: public intake must pass through the Next.js
-- backend, which verifies Turnstile before invoking these narrow RPCs.
begin;

revoke all on function public.submit_scheduled_tour_booking(
  uuid, uuid, jsonb, text, text, text, text
) from public, anon, authenticated;
grant execute on function public.submit_scheduled_tour_booking(
  uuid, uuid, jsonb, text, text, text, text
) to service_role;

revoke all on function public.submit_service_request(
  text, uuid, text, text, text, text, text, timestamptz, timestamptz,
  integer, text, text, text, text, text, numeric
) from public, anon, authenticated;
grant execute on function public.submit_service_request(
  text, uuid, text, text, text, text, text, timestamptz, timestamptz,
  integer, text, text, text, text, text, numeric
) to service_role;

-- Current Cloud grants were checked before this migration: anon/public have no
-- direct DML on the related booking, customer, or service-request tables.

commit;
