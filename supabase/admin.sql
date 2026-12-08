-- Stencit Admin Center: Protokoll und sichere Admin-Funktionen.
-- Einmal im Supabase-Dashboard unter „SQL Editor → New query“ einfügen und ausführen.
-- Grundsatz: Nur der Admin-Server (Cloudflare Worker mit dem geheimen Service-Role-Schlüssel) darf diese Funktionen
-- aufrufen. Die App und angemeldete Nutzer haben keinen Zugriff, nicht einmal lesend.

-- ---------- Protokoll: jede Änderung im Admin Center, nicht löschbar ----------
create table if not exists public.admin_audit (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor      text not null,                         -- E-Mail des Admins (aus Cloudflare Access)
  action     text not null,                         -- z. B. credits.add, plan.set, stripe.package.create
  target     text,                                  -- z. B. Nutzer-ID oder Stripe-ID
  details    jsonb not null default '{}'::jsonb,
  constraint admin_audit_len check (char_length(actor) <= 200 and char_length(action) <= 80 and char_length(coalesce(target, '')) <= 200)
);
create index if not exists admin_audit_time on public.admin_audit (created_at desc);
create index if not exists admin_audit_target on public.admin_audit (target);
alter table public.admin_audit enable row level security;            -- keine Policies = niemand außer Service-Role
revoke all on public.admin_audit from public, anon, authenticated;
-- auch der Server darf nur anhängen und lesen, nicht ändern oder löschen
create or replace function public.admin_audit_lock() returns trigger language plpgsql as $$
begin raise exception 'admin_audit ist schreibgeschützt'; end $$;
drop trigger if exists admin_audit_no_change on public.admin_audit;
create trigger admin_audit_no_change before update or delete on public.admin_audit for each row execute function public.admin_audit_lock();

-- ---------- Credits gutschreiben oder abziehen (atomar, nie unter 0) ----------
create or replace function public.admin_add_tokens(uid uuid, delta integer, actor text, reason text)
returns integer language plpgsql security definer set search_path = public as $$
declare t integer;
begin
  if delta = 0 or abs(delta) > 10000 then raise exception 'ungültige Menge'; end if;
  update profiles set tokens = greatest(0, tokens + delta) where id = uid returning tokens into t;
  if t is null then raise exception 'Nutzer nicht gefunden'; end if;
  insert into admin_audit (actor, action, target, details) values (actor, 'credits.add', uid::text, jsonb_build_object('delta', delta, 'reason', left(reason, 300), 'tokens_after', t));
  return t;
end $$;

-- ---------- Tarif setzen: Unlimited (optional bis Datum) oder zurück auf Free ----------
create or replace function public.admin_set_plan(uid uuid, new_plan text, until timestamptz, actor text, reason text)
returns text language plpgsql security definer set search_path = public as $$
begin
  if new_plan not in ('free', 'unlimited') then raise exception 'ungültiger Tarif'; end if;
  update profiles set plan = new_plan, plan_until = case when new_plan = 'unlimited' then until else null end where id = uid;
  if not found then raise exception 'Nutzer nicht gefunden'; end if;
  insert into admin_audit (actor, action, target, details) values (actor, 'plan.set', uid::text, jsonb_build_object('plan', new_plan, 'until', until, 'reason', left(reason, 300)));
  return new_plan;
end $$;

-- ---------- Allgemeiner Protokolleintrag (z. B. für Stripe-Aktionen) ----------
create or replace function public.admin_log(actor text, action text, target text, details jsonb)
returns void language sql security definer set search_path = public as $$
  insert into admin_audit (actor, action, target, details) values (left(actor, 200), left(action, 80), left(target, 200), coalesce(details, '{}'::jsonb));
$$;

-- Nur der Server (service_role) darf diese Funktionen aufrufen
revoke all on function public.admin_add_tokens(uuid, integer, text, text) from public, anon, authenticated;
revoke all on function public.admin_set_plan(uuid, text, timestamptz, text, text) from public, anon, authenticated;
revoke all on function public.admin_log(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_add_tokens(uuid, integer, text, text) to service_role;
grant execute on function public.admin_set_plan(uuid, text, timestamptz, text, text) to service_role;
grant execute on function public.admin_log(text, text, text, jsonb) to service_role;
grant select, insert on public.admin_audit to service_role;
