// Credits kaufen über Stripe Managed Payments (Stripe ist Verkäufer: Steuern, Rechnung, Erstattungen, Streitfälle).
//   GET  /api/pay/packages   aktive Pakete (Stripe-Produkte mit metadata.stencit_credits, je ein Preis inkl. MwSt.)
//   POST /api/pay/checkout   { price, consent } – nur angemeldet (Supabase-Token) → Stripe-Bezahlseite (URL)
//   POST /api/pay/webhook    Stripe meldet Zahlung/Erstattung; Signatur wird geprüft, dann Gutschrift in Supabase
// Sicherheit: Wie viele Credits ein Kauf bringt, kommt immer aus Stripe (Produkt-Metadaten), nie aus der App.
// Gutgeschrieben wird nur über den Webhook, nicht über die Rückkehr-Seite. Jeder Kauf zählt genau einmal (purchases.id).
// Geheimnisse (Cloudflare → tryonflash → Settings → Variables and Secrets, Typ Secret):
//   STRIPE_SECRET_KEY      eingeschränkter Schlüssel (rk_…): Checkout Sessions schreiben, Products + Prices lesen
//   STRIPE_WEBHOOK_SECRET  Signatur-Geheimnis des Webhooks (whsec_…)
//   SUPABASE_SERVICE_KEY   geheimer Supabase-Schlüssel (nur für credit_purchase / refund_purchase)

const STRIPE_VERSION = "2025-03-31.basil";
const SB_URL = "https://ykxrxwprmeeohctyncnf.supabase.co", SB_PUBLIC = "sb_publishable_6TzaVopBtEE0i-526Vr6mg_u3UR4hCW";
const ORIGIN = "https://stencit.com";
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

function form(obj, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v == null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out); else out.append(key, String(v));
  }
  return out;
}
async function stripe(env, path, params = {}, method = "POST") {
  const qs = method === "GET" ? "?" + form(params) : "";
  const r = await fetch("https://api.stripe.com/v1" + path + qs, { method,
    headers: { Authorization: "Bearer " + env.STRIPE_SECRET_KEY, "Stripe-Version": STRIPE_VERSION, ...(method === "GET" ? {} : { "Content-Type": "application/x-www-form-urlencoded" }) },
    body: method === "GET" ? undefined : form(params) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.error?.message || "Stripe " + r.status); e.status = 502; throw e; }
  return d;
}

// Pakete: aktive Preise mit aktivem Produkt, das stencit_credits trägt; 5 Minuten zwischengespeichert
let cache = { at: 0, list: [] };
async function packages(env) {
  if (Date.now() - cache.at < 300000) return cache.list;
  const r = await stripe(env, "/prices", { active: "true", type: "one_time", limit: "100", "expand[]": "data.product" }, "GET");
  const list = r.data.filter(p => p.product?.active && +p.product.metadata?.stencit_credits > 0 && p.currency === "eur")
    .map(p => ({ price: p.id, credits: +p.product.metadata.stencit_credits, amount: p.unit_amount, currency: p.currency, name: p.product.name }))
    .sort((a, b) => a.credits - b.credits);
  // pro Produkt nur ein Preis (der neueste aktive)
  const seen = new Set(); cache = { at: Date.now(), list: list.filter(p => !seen.has(p.credits) && seen.add(p.credits)) };
  return cache.list;
}

async function userFrom(req) {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok || tok.length > 4000) return null;
  const r = await fetch(SB_URL + "/auth/v1/user", { headers: { apikey: SB_PUBLIC, Authorization: "Bearer " + tok } });
  if (!r.ok) return null;
  const u = await r.json().catch(() => null);
  return u?.id ? u : null;
}

// Stripe-Signatur prüfen: HMAC-SHA256 über "t.payload", höchstens 5 Minuten alt
async function verified(req, secret) {
  const head = req.headers.get("stripe-signature") || "", body = await req.text();
  const parts = Object.fromEntries(head.split(",").map(x => x.split("=")).filter(x => x.length === 2).map(([k, v]) => [k.trim(), v.trim()]));
  const sigs = head.split(",").filter(x => x.trim().startsWith("v1=")).map(x => x.trim().slice(3));
  const t = +parts.t; if (!t || !sigs.length || Math.abs(Date.now() / 1000 - t) > 300) return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`)))].map(b => b.toString(16).padStart(2, "0")).join("");
  const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
  if (!sigs.some(s => same(s, mac))) return null;
  try { return JSON.parse(body); } catch { return null; }
}

async function rpc(env, fn, args) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: "POST",
    headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_KEY, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json().catch(() => null);
}

async function fulfil(env, s) {
  if (s.payment_status !== "paid") return; // z. B. Lastschrift noch offen: kommt später als async_payment_succeeded
  const uid = s.client_reference_id || s.metadata?.uid, credits = +s.metadata?.credits;
  if (!uid || !(credits > 0)) throw new Error("Kauf ohne Nutzer oder Credits: " + s.id);
  await rpc(env, "credit_purchase", { sid: s.id, uid, n: credits, amt: s.amount_total ?? null, cur: s.currency || "", price: s.metadata?.price || "",
    pi: typeof s.payment_intent === "string" ? s.payment_intent : s.payment_intent?.id || "" });
}

export async function pay(req, env, url) {
  const p = url.pathname;
  if (!env.STRIPE_SECRET_KEY) return json({ error: "Bezahlen ist noch nicht eingerichtet" }, 503);

  if (p === "/api/pay/packages" && req.method === "GET") {
    try { return json({ packages: await packages(env) }); } catch (e) { return json({ error: e.message }, 502); }
  }

  if (p === "/api/pay/checkout" && req.method === "POST") {
    if (req.headers.get("origin") !== ORIGIN && !url.hostname.endsWith(".workers.dev")) return json({ error: "nicht erlaubt" }, 403);
    if (env.PAY_LIMIT) { const { success } = await env.PAY_LIMIT.limit({ key: req.headers.get("cf-connecting-ip") || "x" }).catch(() => ({ success: true })); if (!success) return json({ error: "Zu viele Versuche, bitte kurz warten" }, 429); }
    const user = await userFrom(req); if (!user) return json({ error: "Bitte zuerst anmelden" }, 401);
    const b = await req.json().catch(() => ({}));
    if (b.consent !== true) return json({ error: "Bitte bestätige den Hinweis zum Widerrufsrecht" }, 400);
    const pkg = (await packages(env)).find(x => x.price === b.price); if (!pkg) return json({ error: "Dieses Paket gibt es nicht mehr" }, 400);
    const back = `${url.protocol}//${url.host}/`;
    const s = await stripe(env, "/checkout/sessions", {
      mode: "payment", "managed_payments[enabled]": "true", locale: b.lang === "en" ? "en" : "de",
      "line_items[0][price]": pkg.price, "line_items[0][quantity]": "1",
      client_reference_id: user.id, customer_email: user.email || undefined,
      metadata: { uid: user.id, credits: pkg.credits, price: pkg.price, consent: new Date().toISOString() },
      payment_intent_data: { metadata: { uid: user.id, credits: pkg.credits } },
      success_url: back + "?kauf=ok", cancel_url: back + "?kauf=abbruch",
    }).catch(e => ({ error: e.message }));
    if (s.error || !s.url) return json({ error: s.error || "Stripe hat keine Bezahlseite geliefert" }, 502);
    return json({ url: s.url });
  }

  if (p === "/api/pay/webhook" && req.method === "POST") {
    if (!env.STRIPE_WEBHOOK_SECRET || !env.SUPABASE_SERVICE_KEY) return json({ error: "nicht eingerichtet" }, 503);
    const ev = await verified(req, env.STRIPE_WEBHOOK_SECRET); if (!ev) return json({ error: "Signatur ungültig" }, 400);
    try {
      const o = ev.data?.object || {};
      if (ev.type === "checkout.session.completed" || ev.type === "checkout.session.async_payment_succeeded") await fulfil(env, o);
      else if (ev.type === "charge.refunded" && o.refunded && o.payment_intent) await rpc(env, "refund_purchase", { pi: o.payment_intent });
      return json({ ok: true });
    } catch (e) { console.error("webhook", ev.type, e.message); return json({ error: "Fehler beim Verbuchen" }, 500); } // Stripe versucht es erneut
  }
  return json({ error: "nicht gefunden" }, 404);
}
