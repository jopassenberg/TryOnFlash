-- Stencit: Credit-Käufe über Stripe (Managed Payments).
-- Einmal im Supabase-Dashboard unter „SQL Editor → New query“ einfügen und ausführen (nach schema.sql und admin.sql).
-- Ablauf: Stripe meldet einen bezahlten Kauf an den App-Server (Webhook, Signatur geprüft). Nur dieser Server ruft
-- credit_purchase mit dem geheimen Service-Role-Schlüssel auf. Jeder Stripe-Kauf wird genau einmal gutgeschrieben,
-- auch wenn Stripe dieselbe Meldung mehrmals schickt. Erstattungen ziehen die Credits wieder ab (nie unter 0).

create table if not exists public.purchases (
  id             text primary key,                 -- Stripe Checkout Session (cs_…)
  user_id        uuid references auth.users on delete set null,
  credits        integer not null check (credits > 0),
  amount         integer,                          -- bezahlter Betrag in Cent (inkl. Steuer)
  currency       text,
  price_id       text,
  payment_intent text unique,
  status         text not null default 'paid' check (status in ('paid', 'refunded')),
  created_at     timestamptz not null default now(),
  refunded_at    timestamptz
);
create index if not exists purchases_user on public.purchases (user_id, created_at desc);
alter table public.purchases enable row level security;
revoke all on public.purchases from public, anon, authenticated;
grant select on public.purchases to authenticated;
drop policy if exists "eigene Käufe lesen" on public.purchases;
create policy "eigene Käufe lesen" on public.purchases for select to authenticated using (auth.uid() = user_id);

-- Kauf gutschreiben. Rückgabe: neuer Credit-Stand, oder null, wenn dieser Kauf schon gutgeschrieben war.
create or replace function public.credit_purchase(sid text, uid uuid, n integer, amt integer, cur text, price text, pi text)
returns integer language plpgsql security definer set search_path = public as $$
declare t integer;
begin
  if n is null or n < 1 or n > 1000 then raise exception 'ungültige Credit-Zahl'; end if;
  insert into purchases (id, user_id, credits, amount, currency, price_id, payment_intent)
    values (sid, uid, n, amt, left(cur, 3), left(price, 100), nullif(pi, ''))
    on conflict do nothing;
  if not found then return null; end if;
  update profiles set tokens = tokens + n where id = uid returning tokens into t;
  insert into admin_audit (actor, action, target, details)
    values ('stripe', 'credits.purchase', uid::text, jsonb_build_object('delta', n, 'session', sid, 'amount', amt, 'currency', cur, 'tokens_after', t));
  return t;
end $$;

-- Erstattung: Credits dieses Kaufs wieder abziehen (höchstens so viele, wie noch da sind). Rückgabe: neuer Stand oder null.
create or replace function public.refund_purchase(pi text)
returns integer language plpgsql security definer set search_path = public as $$
declare p purchases; t integer;
begin
  update purchases set status = 'refunded', refunded_at = now() where payment_intent = pi and status = 'paid' returning * into p;
  if not found then return null; end if;
  update profiles set tokens = greatest(0, tokens - p.credits) where id = p.user_id returning tokens into t;
  insert into admin_audit (actor, action, target, details)
    values ('stripe', 'credits.refund', p.user_id::text, jsonb_build_object('delta', -p.credits, 'session', p.id, 'amount', p.amount, 'tokens_after', t));
  return t;
end $$;

revoke all on function public.credit_purchase(text, uuid, integer, integer, text, text, text) from public, anon, authenticated;
revoke all on function public.refund_purchase(text) from public, anon, authenticated;
grant execute on function public.credit_purchase(text, uuid, integer, integer, text, text, text) to service_role;
grant execute on function public.refund_purchase(text) to service_role;
