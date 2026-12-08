// Besucherzahlen ohne Cookies (POST /api/t)
//
// Datenschutz, bewusst so gebaut:
//   – Kein Cookie, kein Local Storage, keine Geräte-Kennung: auf dem Gerät wird nichts gespeichert oder ausgelesen.
//   – Die IP-Adresse wird nie gespeichert. Aus IP + Browser-Kennung + einem Zufallswert, der jeden Tag neu gewürfelt
//     und danach gelöscht wird, entsteht eine Tages-Kennung (gekürzter SHA-256). So zählen wir „verschiedene Besucher
//     pro Tag“, können aber niemanden über Tage hinweg wiedererkennen und nichts auf eine Person zurückführen.
//   – Gespeichert werden nur grobe Angaben: Seite, Herkunfts-Website (nur Domain), Land, Gerätetyp, Browser, System, Sprache.
//   – Wer „Do Not Track“ oder „Global Privacy Control“ eingeschaltet hat, wird gar nicht gezählt. Bots auch nicht.
//   – Rohdaten werden nach 13 Monaten gelöscht.
// Speicher: Cloudflare D1 „stencit-analytics“ (EU), Bindung DB. Das Admin Center liest dieselbe Datenbank.

export const EVENTS = new Set(["pageview", "photo", "scan", "motif", "tattoo", "flash_save", "share", "print", "account_open", "login", "limit", "waitlist_join"]);
const KEEP_DAYS = 400;
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|curl|wget|python|headless|lighthouse|pingdom|monitor/i;

let ready = false;
export async function ensureSchema(db) {
  if (ready) return;
  await db.batch([
    db.prepare(`create table if not exists events (ts integer not null, day text not null, vid text not null, name text not null,
      path text, ref text, src text, country text, device text, browser text, os text, lang text)`),
    db.prepare("create index if not exists events_day on events (day, name)"),
    db.prepare("create table if not exists salts (day text primary key, salt text not null)"),
  ]);
  ready = true;
}

const clip = (s, n) => String(s || "").slice(0, n);
function device(ua) { return /ipad|tablet|(android(?!.*mobile))/i.test(ua) ? "Tablet" : /mobi|iphone|ipod|android/i.test(ua) ? "Handy" : "Computer"; }
function browser(ua) {
  return /edg\//i.test(ua) ? "Edge" : /opr\/|opera/i.test(ua) ? "Opera" : /samsungbrowser/i.test(ua) ? "Samsung" : /firefox|fxios/i.test(ua) ? "Firefox"
    : /instagram/i.test(ua) ? "Instagram" : /fban|fbav/i.test(ua) ? "Facebook" : /tiktok|musical_ly|bytedance/i.test(ua) ? "TikTok"
    : /crios|chrome/i.test(ua) ? "Chrome" : /safari/i.test(ua) ? "Safari" : "Andere";
}
function os(ua) { return /iphone|ipad|ipod/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /mac os x/i.test(ua) ? "macOS" : /windows/i.test(ua) ? "Windows" : /linux/i.test(ua) ? "Linux" : "Andere"; }
function refHost(r, self) {
  try { const h = new URL(r).hostname.replace(/^www\./, "").replace(/^(l|lm|m)\.(facebook|instagram)\.com$/, "$2.com"); return h && h !== self ? clip(h, 80) : ""; } catch { return ""; }
}
async function hex(s) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function saltFor(db, day) {
  const row = await db.prepare("select salt from salts where day = ?").bind(day).first();
  if (row) return row.salt;
  const salt = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, "0")).join("");
  await db.prepare("insert or ignore into salts (day, salt) values (?, ?)").bind(day, salt).run();
  const again = await db.prepare("select salt from salts where day = ?").bind(day).first(); // falls zwei gleichzeitig gewürfelt haben
  await db.prepare("delete from salts where day < ?").bind(day).run(); // alte Zufallswerte weg: alte Kennungen lassen sich nicht mehr bilden
  return again.salt;
}

export async function track(req, env, ctx, url) {
  const ok = new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  if (req.method !== "POST" || !env.DB) return ok;
  const ua = req.headers.get("user-agent") || "";
  if (!ua || BOT.test(ua) || req.headers.get("dnt") === "1" || req.headers.get("sec-gpc") === "1") return ok;
  if (Number(req.headers.get("content-length") || 0) > 2000) return ok;
  const ip = req.headers.get("cf-connecting-ip") || "";
  if (env.TRACK_LIMIT) { const { success } = await env.TRACK_LIMIT.limit({ key: ip || "x" }).catch(() => ({ success: true })); if (!success) return ok; }
  let b; try { b = JSON.parse(await req.text()); } catch { return ok; }
  const name = String(b?.n || ""); if (!EVENTS.has(name)) return ok;
  let path = "/"; try { path = new URL(String(b.p || "/"), url.origin).pathname; } catch {}
  path = clip(path.replace(/\/f\/[A-Za-z0-9_-]+.*/, "/f/…").replace(/\.html$/, "").replace(/\/index$/, "/").replace(/(.)\/$/, "$1"), 120); // Teilen-Links nicht einzeln, /privacy.html = /privacy
  const src = clip(String(b.u || "").toLowerCase().replace(/[^a-z0-9._-]/g, ""), 40);
  const now = new Date(), day = now.toISOString().slice(0, 10), cf = req.cf || {};
  const lang = clip((req.headers.get("accept-language") || "").split(/[,;-]/)[0].toLowerCase(), 5);
  ctx.waitUntil((async () => {
    await ensureSchema(env.DB);
    const vid = (await hex(`${await saltFor(env.DB, day)}|${ip}|${ua}|${url.hostname}`)).slice(0, 16);
    await env.DB.prepare("insert into events (ts, day, vid, name, path, ref, src, country, device, browser, os, lang) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(now.getTime(), day, vid, name, path, name === "pageview" ? refHost(b.r, url.hostname) : "", src, clip(cf.country, 2), device(ua), browser(ua), os(ua), lang).run();
    if (Math.random() < 0.01) { // ab und zu aufräumen
      const old = new Date(now.getTime() - KEEP_DAYS * 86400000).toISOString().slice(0, 10);
      await env.DB.prepare("delete from events where day < ?").bind(old).run();
    }
  })().catch(e => console.warn("track", e.message)));
  return ok;
}
