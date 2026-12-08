// Stencit Admin Center – Server (Cloudflare Worker)
//
// Sicherheit, in dieser Reihenfolge, bei JEDER Anfrage (auch für die Seite selbst):
//   1. Cloudflare Access steht davor: ohne Anmeldung (E-Mail-Code oder Google, mit 2FA) kommt niemand bis hierher.
//   2. Der Worker prüft das Access-Token selbst (Signatur, Ablauf, Zielgruppe) – falls Access einmal falsch eingestellt ist.
//   3. Die E-Mail aus dem Token muss in ADMIN_EMAILS stehen.
//   4. Ändernde Anfragen (POST) brauchen denselben Ursprung und einen eigenen Header (Schutz gegen fremde Formulare).
// Geheime Schlüssel (Supabase, Stripe) liegen nur als Secrets im Worker und verlassen den Server nie.
// Jede Änderung landet im Protokoll (admin_audit), das niemand ändern oder löschen kann.

const SEC = {
  "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer", "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...SEC } });
const deny = (status = 403) => new Response(status === 401 ? "Nicht angemeldet" : "Kein Zugriff", { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...SEC } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const who = await adminFrom(req, env);
    if (!who) return deny(401);
    if (url.pathname.startsWith("/api/")) {
      if (req.method !== "GET") { // gleiche Herkunft + eigener Header, sonst abweisen
        if (req.headers.get("Origin") !== env.ORIGIN || req.headers.get("X-Stencit-Admin") !== "1") return deny();
      }
      try { return await api(req, env, url, who); }
      catch (e) { console.error(e); return json({ error: String(e.message || e).slice(0, 200) }, e.status || 500); }
    }
    const res = await env.ASSETS.fetch(req), h = new Headers(res.headers);
    for (const [k, v] of Object.entries(SEC)) h.set(k, v);
    return new Response(res.body, { status: res.status, headers: h });
  },
};

// ---------- Zugang: Cloudflare-Access-Token prüfen ----------
let jwks = null, jwksAt = 0;
const b64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), c => c.charCodeAt(0));
export async function adminFrom(req, env, now = Date.now()) {
  const token = req.headers.get("Cf-Access-Jwt-Assertion") || "";
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD || !token) return null;
  const parts = token.split("."); if (parts.length !== 3) return null;
  let head, body; try { head = JSON.parse(new TextDecoder().decode(b64u(parts[0]))); body = JSON.parse(new TextDecoder().decode(b64u(parts[1]))); } catch { return null; }
  if (head.alg !== "RS256") return null;
  const iss = `https://${env.ACCESS_TEAM}.cloudflareaccess.com`;
  if (body.iss !== iss) return null;
  if (!(Array.isArray(body.aud) ? body.aud : [body.aud]).includes(env.ACCESS_AUD)) return null;
  if (!body.exp || body.exp * 1000 < now || (body.nbf && body.nbf * 1000 > now + 60000)) return null;
  if (!jwks || now - jwksAt > 3600000) { const r = await fetch(`${iss}/cdn-cgi/access/certs`); if (!r.ok) return null; jwks = (await r.json()).keys || []; jwksAt = now; }
  const jwk = jwks.find(k => k.kid === head.kid); if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64u(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!ok) return null;
  const email = String(body.email || "").toLowerCase(), allowed = String(env.ADMIN_EMAILS || "").toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
  return allowed.includes(email) ? email : null;
}

// ---------- Supabase (mit geheimem Schlüssel, nur hier auf dem Server) ----------
async function sb(env, path, { method = "GET", body, headers = {} } = {}) {
  if (!env.SUPABASE_SERVICE_KEY) throw Object.assign(new Error("Supabase-Schlüssel fehlt (Secret SUPABASE_SERVICE_KEY)"), { status: 503 });
  const r = await fetch(env.SUPABASE_URL + path, { method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, "Content-Type": "application/json", ...headers } });
  const text = await r.text(), data = text ? JSON.parse(text) : null;
  if (!r.ok) throw Object.assign(new Error(data?.message || data?.msg || `Supabase ${r.status}`), { status: 502 });
  return { data, count: Number((r.headers.get("content-range") || "").split("/")[1]) || null };
}
const rpc = (env, fn, args) => sb(env, `/rest/v1/rpc/${fn}`, { method: "POST", body: args }).then(r => r.data);
const log = (env, who, action, target, details) => rpc(env, "admin_log", { actor: who, action, target, details });
const count = async (env, table, filter = "") => (await sb(env, `/rest/v1/${table}?select=*${filter}`, { method: "HEAD", headers: { Prefer: "count=exact", Range: "0-0" } })).count || 0;

// ---------- Stripe (eingeschränkter Schlüssel, nur hier auf dem Server) ----------
const form = (o, pre = "") => Object.entries(o).flatMap(([k, v]) => v && typeof v === "object" ? form(v, pre ? `${pre}[${k}]` : k) : [[pre ? `${pre}[${k}]` : k, String(v)]]);
async function stripe(env, path, params, method) {
  if (!env.STRIPE_SECRET_KEY) throw Object.assign(new Error("Stripe ist noch nicht verbunden (Secret STRIPE_SECRET_KEY)"), { status: 503 });
  const m = method || (params ? "POST" : "GET"), q = params ? new URLSearchParams(form(params)).toString() : "";
  const r = await fetch(`https://api.stripe.com/v1${path}${m === "GET" && q ? "?" + q : ""}`, { method: m, body: m === "GET" ? undefined : q,
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded", "Stripe-Version": "2024-06-20" } });
  const data = await r.json(); if (!r.ok) throw Object.assign(new Error(data.error?.message || `Stripe ${r.status}`), { status: 502 });
  return data;
}

// ---------- API ----------
const UUID = /^[0-9a-f-]{36}$/i;
async function api(req, env, url, who) {
  const p = url.pathname, body = req.method === "POST" ? await req.json().catch(() => ({})) : null;
  if (p === "/api/me") return json({ email: who, stripe: !!env.STRIPE_SECRET_KEY, supabase: !!env.SUPABASE_SERVICE_KEY, mode: (env.STRIPE_SECRET_KEY || "").includes("_test_") ? "test" : "live" });

  if (p === "/api/stats") {
    const day = 86400000, d7 = new Date(Date.now() - 7 * day).toISOString(), month = new Date(); month.setUTCDate(1);
    const [users, new7, unlimited, withTokens, uses] = await Promise.all([
      count(env, "profiles"), count(env, "profiles", `&created_at=gte.${d7}`), count(env, "profiles", "&plan=eq.unlimited"),
      count(env, "profiles", "&tokens=gt.0"), count(env, "motif_uses", `&period=eq.${month.toISOString().slice(0, 10)}`)]);
    return json({ users, new7, unlimited, withTokens, usesThisMonth: uses });
  }

  if (p === "/api/users") { // Nutzer: Auth (E-Mail, letzte Anmeldung) + Profil (Credits, Tarif)
    const q = (url.searchParams.get("q") || "").toLowerCase().slice(0, 100), page = Math.max(1, +url.searchParams.get("page") || 1);
    const { data } = await sb(env, `/auth/v1/admin/users?page=${q ? 1 : page}&per_page=${q ? 1000 : 50}`);
    let list = (data.users || []).filter(u => !q || (u.email || "").toLowerCase().includes(q) || (u.user_metadata?.full_name || "").toLowerCase().includes(q) || u.id === q).slice(0, 50);
    const ids = list.map(u => u.id), prof = ids.length ? (await sb(env, `/rest/v1/profiles?select=id,name,plan,plan_until,tokens,created_at&id=in.(${ids.join(",")})`)).data : [];
    const by = Object.fromEntries(prof.map(x => [x.id, x]));
    return json({ users: list.map(u => ({ id: u.id, email: u.email, created: u.created_at, last: u.last_sign_in_at, provider: u.app_metadata?.provider, ...by[u.id] })), page });
  }

  const m = p.match(/^\/api\/users\/([^/]+)(\/credits|\/plan)?$/);
  if (m) {
    const id = m[1]; if (!UUID.test(id)) return json({ error: "ungültige ID" }, 400);
    if (!m[2] && req.method === "GET") {
      const [{ data: u }, { data: pr }, stencils, uses, { data: audit }] = await Promise.all([
        sb(env, `/auth/v1/admin/users/${id}`), sb(env, `/rest/v1/profiles?select=*&id=eq.${id}`), count(env, "stencils", `&user_id=eq.${id}`),
        count(env, "motif_uses", `&user_id=eq.${id}`), sb(env, `/rest/v1/admin_audit?select=*&target=eq.${id}&order=created_at.desc&limit=30`)]);
      return json({ id, email: u.email, created: u.created_at, last: u.last_sign_in_at, provider: u.app_metadata?.provider, profile: pr[0] || null, stencils, uses, audit });
    }
    if (m[2] === "/credits" && req.method === "POST") {
      const delta = Math.trunc(+body.delta), reason = String(body.reason || "").trim();
      if (!delta || Math.abs(delta) > 10000) return json({ error: "Menge zwischen −10.000 und 10.000" }, 400);
      if (reason.length < 3) return json({ error: "Bitte einen Grund angeben" }, 400);
      return json({ tokens: await rpc(env, "admin_add_tokens", { uid: id, delta, actor: who, reason }) });
    }
    if (m[2] === "/plan" && req.method === "POST") {
      const plan = body.plan === "unlimited" ? "unlimited" : body.plan === "free" ? "free" : null, reason = String(body.reason || "").trim();
      const until = body.until ? new Date(body.until) : null;
      if (!plan) return json({ error: "ungültiger Tarif" }, 400);
      if (reason.length < 3) return json({ error: "Bitte einen Grund angeben" }, 400);
      if (until && (isNaN(until) || until < new Date())) return json({ error: "Datum liegt in der Vergangenheit" }, 400);
      return json({ plan: await rpc(env, "admin_set_plan", { uid: id, new_plan: plan, until: until ? until.toISOString() : null, actor: who, reason }) });
    }
  }

  if (p === "/api/audit") return json({ audit: (await sb(env, "/rest/v1/admin_audit?select=*&order=created_at.desc&limit=100")).data });

  // Stripe: Credit-Pakete = Produkte mit metadata.stencit_credits, je ein aktiver Preis
  if (p === "/api/stripe/packages" && req.method === "GET") {
    const prods = await stripe(env, "/products", { active: "true", limit: "100" }, "GET");
    const prices = await stripe(env, "/prices", { active: "true", limit: "100" }, "GET");
    const list = prods.data.filter(x => x.metadata?.stencit_credits).map(x => ({ id: x.id, name: x.name, credits: +x.metadata.stencit_credits,
      price: prices.data.filter(pr => pr.product === x.id).map(pr => ({ id: pr.id, amount: pr.unit_amount, currency: pr.currency }))[0] || null, created: x.created }));
    return json({ packages: list.sort((a, b) => a.credits - b.credits) });
  }
  if (p === "/api/stripe/packages" && req.method === "POST") {
    const name = String(body.name || "").trim().slice(0, 80), credits = Math.trunc(+body.credits), cents = Math.round(+body.amount * 100);
    if (!name || !(credits >= 1 && credits <= 1000) || !(cents >= 50 && cents <= 100000)) return json({ error: "Name, 1–1000 Credits, Preis 0,50–1000 €" }, 400);
    const prod = await stripe(env, "/products", { name, metadata: { stencit_credits: credits } });
    const price = await stripe(env, "/prices", { product: prod.id, currency: "eur", unit_amount: cents, tax_behavior: "inclusive", metadata: { stencit_credits: credits } });
    await stripe(env, `/products/${prod.id}`, { default_price: price.id });
    await log(env, who, "stripe.package.create", prod.id, { name, credits, amount: cents, price: price.id });
    return json({ id: prod.id, price: price.id });
  }
  const arch = p.match(/^\/api\/stripe\/packages\/(prod_[A-Za-z0-9]+)\/archive$/);
  if (arch && req.method === "POST") {
    await stripe(env, `/products/${arch[1]}`, { active: "false" });
    await log(env, who, "stripe.package.archive", arch[1], {});
    return json({ ok: true });
  }
  if (p === "/api/stripe/payments") {
    const s = await stripe(env, "/checkout/sessions", { limit: "30" }, "GET");
    return json({ payments: s.data.map(x => ({ id: x.id, amount: x.amount_total, currency: x.currency, status: x.payment_status, email: x.customer_details?.email || null, created: x.created, user: x.client_reference_id || null })) });
  }
  return json({ error: "nicht gefunden" }, 404);
}
