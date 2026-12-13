-- Stripe: prețuri pe plan (lunar/anual), câmpuri de abonament și procesare idempotentă extinsă.
alter table plans add column stripe_price_monthly text, add column stripe_price_yearly text, add column price_yearly_minor bigint;
-- Ipoteză comercială de lucru: anual = 10 luni (2 luni gratuite). Editabilă din administrare.
update plans set price_yearly_minor = price_minor * 10 where price_minor is not null;
alter table subscriptions add column billing_interval text check (billing_interval in ('month','year')),
  add column stripe_price_id text, add column pending_stripe_subscription_id text;
create unique index subscriptions_stripe_customer_uq on subscriptions (stripe_customer_id) where stripe_customer_id is not null;
create unique index subscriptions_stripe_sub_uq on subscriptions (stripe_subscription_id) where stripe_subscription_id is not null;

drop function apply_subscription_event(text,text,uuid,text,text,timestamptz,text,text,timestamptz,jsonb);
create function apply_subscription_event(p_event_id text, p_type text, p_org uuid, p_plan text, p_status text, p_period_end timestamptz,
  p_customer text, p_sub text, p_event_created timestamptz, p_payload jsonb default null,
  p_cancel_at_period_end boolean default false, p_interval text default null, p_price text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare ins int;
begin
  insert into billing_events (stripe_event_id, type, organization_id, payload) values (p_event_id, p_type, p_org, p_payload) on conflict do nothing;
  get diagnostics ins = row_count;
  if ins = 0 then return false; end if;
  insert into subscriptions (organization_id, plan_code, status, current_period_end, stripe_customer_id, stripe_subscription_id, last_event_at, grace_until, cancel_at_period_end, billing_interval, stripe_price_id)
    values (p_org, p_plan, p_status, p_period_end, p_customer, p_sub, p_event_created, case when p_status = 'past_due' then now() + interval '7 days' end, p_cancel_at_period_end, p_interval, p_price)
  on conflict (organization_id) do update set
    plan_code = excluded.plan_code, status = excluded.status, current_period_end = excluded.current_period_end,
    stripe_customer_id = coalesce(excluded.stripe_customer_id, subscriptions.stripe_customer_id),
    stripe_subscription_id = coalesce(excluded.stripe_subscription_id, subscriptions.stripe_subscription_id),
    cancel_at_period_end = excluded.cancel_at_period_end,
    billing_interval = coalesce(excluded.billing_interval, subscriptions.billing_interval),
    stripe_price_id = coalesce(excluded.stripe_price_id, subscriptions.stripe_price_id),
    pending_stripe_subscription_id = case when subscriptions.pending_stripe_subscription_id = excluded.stripe_subscription_id then null else subscriptions.pending_stripe_subscription_id end,
    last_event_at = excluded.last_event_at, updated_at = now(),
    grace_until = case when excluded.status = 'past_due' then coalesce(subscriptions.grace_until, now() + interval '7 days') else null end
  where subscriptions.last_event_at is null or subscriptions.last_event_at <= excluded.last_event_at;
  return true;
end $$;
revoke all on function apply_subscription_event(text,text,uuid,text,text,timestamptz,text,text,timestamptz,jsonb,boolean,text,text) from public, anon, authenticated;
grant execute on function apply_subscription_event(text,text,uuid,text,text,timestamptz,text,text,timestamptz,jsonb,boolean,text,text) to service_role;

-- Evenimente fără efect de stare (audit): idempotent
create function record_billing_event(p_event_id text, p_type text, p_org uuid, p_payload jsonb default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare ins int;
begin
  insert into billing_events (stripe_event_id, type, organization_id, payload) values (p_event_id, p_type, p_org, p_payload) on conflict do nothing;
  get diagnostics ins = row_count; return ins > 0;
end $$;
revoke all on function record_billing_event(text,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function record_billing_event(text,text,uuid,jsonb) to service_role;
