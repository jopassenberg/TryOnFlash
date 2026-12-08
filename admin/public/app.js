// Stencit Admin Center – Oberfläche. Keine Geheimnisse hier: alles Kritische macht der Server (src/worker.js).
const $ = s => document.querySelector(s), main = $("#main");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const date = s => s ? new Date(typeof s === "number" ? s * 1000 : s).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "–";
const day = s => s ? new Date(s).toLocaleDateString("de-DE", { dateStyle: "medium" }) : "–";
const eur = (c, cur = "eur") => c == null ? "–" : (c / 100).toLocaleString("de-DE", { style: "currency", currency: cur.toUpperCase() });
const ACTIONS = { "credits.add": "Credits", "plan.set": "Tarif", "stripe.package.create": "Paket angelegt", "stripe.package.archive": "Paket archiviert" };
let ME = null;

async function api(path, body) {
  const r = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json", "X-Stencit-Admin": "1" }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Fehler ${r.status}`);
  return j;
}
function toast(t, err) { const el = Object.assign(document.createElement("div"), { className: "toast" + (err ? " err" : ""), textContent: t }); document.body.append(el); setTimeout(() => el.remove(), 2800); }
// Kritische Aktionen immer bestätigen
function confirmBox(title, text, ok = "Bestätigen", danger = false) {
  return new Promise(res => {
    const bg = Object.assign(document.createElement("div"), { className: "modal-bg" });
    bg.innerHTML = `<div class="modal" role="dialog" aria-label="${esc(title)}"><h3>${esc(title)}</h3><p>${text}</p><div class="row" style="justify-content:flex-end"><button class="btn outline" data-n>Abbrechen</button><button class="btn ${danger ? "danger" : "primary"}" data-y>${esc(ok)}</button></div></div>`;
    const done = v => { bg.remove(); res(v); }; bg.onclick = e => { if (e.target === bg) done(false); };
    bg.querySelector("[data-n]").onclick = () => done(false); bg.querySelector("[data-y]").onclick = () => done(true);
    document.body.append(bg); bg.querySelector("[data-y]").focus();
  });
}
const setupHint = () => ME && (!ME.supabase || !ME.stripe) ? `<div class="banner">${!ME.supabase ? "Supabase ist noch nicht verbunden (Secret SUPABASE_SERVICE_KEY). " : ""}${!ME.stripe ? "Stripe ist noch nicht verbunden (Secret STRIPE_SECRET_KEY). " : ""}Anleitung: docs/admin-setup.md</div>` : "";

// ---------- Ansichten ----------
const VIEWS = {
  async home() {
    main.innerHTML = `<div class="head"><div><h1>Übersicht</h1><p>Wie es Stencit gerade geht</p></div></div>${setupHint()}<div class="kpis" id="kpis"></div>
      <div class="card"><h2>Letzte Änderungen</h2><div id="last"></div></div>`;
    try {
      const s = await api("/api/stats");
      $("#kpis").innerHTML = [["Nutzer gesamt", s.users], ["Neu in 7 Tagen", s.new7], ["Unlimited", s.unlimited], ["Mit gekauften Credits", s.withTokens], ["Motive diesen Monat", s.usesThisMonth]]
        .map(([t, v]) => `<div class="kpi"><span>${t}</span><b>${(v ?? 0).toLocaleString("de-DE")}</b></div>`).join("");
    } catch (e) { $("#kpis").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    try { const { audit } = await api("/api/audit"); $("#last").innerHTML = auditTable(audit.slice(0, 8)); } catch (e) { $("#last").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  },

  async users() {
    main.innerHTML = `<div class="head"><div><h1>Nutzer</h1><p>Suchen, Credits vergeben, Unlimited freischalten</p></div>
      <input class="input" id="q" placeholder="E-Mail, Name oder ID" style="width:min(340px,100%)" autocomplete="off"></div>${setupHint()}
      <div class="card"><div id="list"><div class="empty">Lädt …</div></div></div>`;
    let t = 0; const load = async () => {
      try { const { users } = await api("/api/users?q=" + encodeURIComponent($("#q").value.trim()));
        $("#list").innerHTML = users.length ? `<table><thead><tr><th>E-Mail</th><th class="hide-sm">Name</th><th>Tarif</th><th>Credits</th><th class="hide-sm">Registriert</th><th class="hide-sm">Zuletzt aktiv</th></tr></thead><tbody>${users.map(u => `
          <tr data-id="${u.id}"><td>${esc(u.email)}</td><td class="hide-sm muted">${esc(u.name || "–")}</td><td>${planTag(u)}</td><td class="num">${u.tokens ?? 0}</td><td class="hide-sm muted">${day(u.created)}</td><td class="hide-sm muted">${day(u.last)}</td></tr>`).join("")}</tbody></table>`
          : `<div class="empty">Keine Nutzer gefunden</div>`;
        $("#list").querySelectorAll("tr[data-id]").forEach(tr => tr.onclick = () => userDrawer(tr.dataset.id));
      } catch (e) { $("#list").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    };
    $("#q").oninput = () => { clearTimeout(t); t = setTimeout(load, 300); }; load();
  },

  async packages() {
    main.innerHTML = `<div class="head"><div><h1>Credits &amp; Pakete</h1><p>Pakete in Stripe anlegen und mit Credits verknüpfen</p></div><span class="tag ${ME?.mode === "live" ? "bad" : "warn"}">${ME?.stripe ? (ME.mode === "live" ? "Stripe Live" : "Stripe Testmodus") : "Stripe nicht verbunden"}</span></div>${setupHint()}
      <div class="card"><h2>Aktive Pakete</h2><div id="pk"><div class="empty">Lädt …</div></div></div>
      <div class="card"><h2>Neues Paket</h2>
        <div class="row" style="align-items:end">
          <div class="field" style="flex:2;min-width:180px"><label>Name (sieht der Kunde)</label><input class="input" id="pName" placeholder="10 Credits"></div>
          <div class="field"><label>Credits</label><input class="input" id="pCredits" type="number" min="1" max="1000" value="10" style="width:110px"></div>
          <div class="field"><label>Preis in € (inkl. MwSt.)</label><input class="input" id="pAmount" type="number" min=".5" step=".01" value="4.99" style="width:140px"></div>
          <button class="btn primary" id="pCreate">Anlegen</button></div>
        <p class="hint">Das Paket wird als Produkt mit Preis in Stripe angelegt. Die Zahl der Credits steht in den Metadaten (stencit_credits), daran erkennt die App nach dem Kauf, wie viele Credits sie gutschreibt.</p></div>`;
    const load = async () => { try { const { packages } = await api("/api/stripe/packages");
      $("#pk").innerHTML = packages.length ? `<table><thead><tr><th>Name</th><th>Credits</th><th>Preis</th><th class="hide-sm">Pro Credit</th><th class="hide-sm">Stripe-ID</th><th></th></tr></thead><tbody>${packages.map(x => `
        <tr><td>${esc(x.name)}</td><td class="num">${x.credits}</td><td class="num">${eur(x.price?.amount, x.price?.currency)}</td><td class="num hide-sm muted">${x.price ? eur(Math.round(x.price.amount / x.credits)) : "–"}</td><td class="hide-sm muted">${esc(x.id)}</td><td style="text-align:right"><button class="btn danger" data-arch="${esc(x.id)}" data-name="${esc(x.name)}">Archivieren</button></td></tr>`).join("")}</tbody></table>`
        : `<div class="empty">Noch keine Pakete</div>`;
      $("#pk").querySelectorAll("[data-arch]").forEach(b => b.onclick = async e => { e.stopPropagation();
        if (!await confirmBox("Paket archivieren?", `„${esc(b.dataset.name)}“ ist danach nicht mehr kaufbar. Bereits gekaufte Credits bleiben.`, "Archivieren", true)) return;
        try { await api(`/api/stripe/packages/${b.dataset.arch}/archive`, {}); toast("Paket archiviert"); load(); } catch (er) { toast(er.message, true); } });
    } catch (e) { $("#pk").innerHTML = `<div class="empty">${esc(e.message)}</div>`; } };
    $("#pCreate").onclick = async () => {
      const name = $("#pName").value.trim() || `${$("#pCredits").value} Credits`, credits = +$("#pCredits").value, amount = +$("#pAmount").value;
      if (!await confirmBox("Paket anlegen?", `<b>${esc(name)}</b>: ${credits} Credits für ${eur(Math.round(amount * 100))} in ${ME?.mode === "live" ? "<b>Stripe Live</b> (echte Zahlungen)" : "Stripe Testmodus"}.`, "Anlegen")) return;
      try { await api("/api/stripe/packages", { name, credits, amount }); toast("Paket angelegt"); load(); } catch (e) { toast(e.message, true); }
    };
    load();
  },

  async payments() {
    main.innerHTML = `<div class="head"><div><h1>Zahlungen</h1><p>Die letzten Käufe aus Stripe</p></div></div>${setupHint()}<div class="card"><div id="pay"><div class="empty">Lädt …</div></div></div>`;
    try { const { payments } = await api("/api/stripe/payments");
      $("#pay").innerHTML = payments.length ? `<table><thead><tr><th>Datum</th><th>E-Mail</th><th>Betrag</th><th>Status</th></tr></thead><tbody>${payments.map(x => `
        <tr><td class="muted">${date(x.created)}</td><td>${esc(x.email || "–")}</td><td class="num">${eur(x.amount, x.currency)}</td><td>${x.status === "paid" ? '<span class="tag ok">bezahlt</span>' : `<span class="tag">${esc(x.status)}</span>`}</td></tr>`).join("")}</tbody></table>`
        : `<div class="empty">Noch keine Zahlungen</div>`;
    } catch (e) { $("#pay").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  },

  async audit() {
    main.innerHTML = `<div class="head"><div><h1>Protokoll</h1><p>Jede Änderung im Admin Center. Einträge lassen sich nicht ändern oder löschen.</p></div></div><div class="card"><div id="au"><div class="empty">Lädt …</div></div></div>`;
    try { const { audit } = await api("/api/audit"); $("#au").innerHTML = auditTable(audit); } catch (e) { $("#au").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  },
};

const planTag = u => u.plan === "unlimited" && (!u.plan_until || new Date(u.plan_until) > new Date()) ? `<span class="tag dark">Unlimited${u.plan_until ? " bis " + day(u.plan_until) : ""}</span>` : `<span class="tag">Free</span>`;
function auditText(a) {
  const d = a.details || {};
  if (a.action === "credits.add") return `${d.delta > 0 ? "+" : ""}${d.delta} Credits (jetzt ${d.tokens_after})${d.reason ? " · " + esc(d.reason) : ""}`;
  if (a.action === "plan.set") return `${d.plan === "unlimited" ? "Unlimited" + (d.until ? " bis " + day(d.until) : "") : "Free"}${d.reason ? " · " + esc(d.reason) : ""}`;
  if (a.action.startsWith("stripe.package")) return `${esc(d.name || a.target)}${d.credits ? " · " + d.credits + " Credits · " + eur(d.amount) : ""}`;
  return esc(JSON.stringify(d));
}
const auditTable = list => list?.length ? `<table><thead><tr><th>Zeit</th><th>Wer</th><th>Was</th><th>Details</th></tr></thead><tbody>${list.map(a => `
  <tr style="cursor:default"><td class="muted">${date(a.created_at)}</td><td class="muted">${esc(a.actor)}</td><td>${esc(ACTIONS[a.action] || a.action)}</td><td>${auditText(a)}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">Noch keine Einträge</div>`;

// ---------- Nutzer-Detail: Credits und Unlimited ----------
async function userDrawer(id) {
  const bg = Object.assign(document.createElement("div"), { className: "drawer-bg" }), dr = Object.assign(document.createElement("aside"), { className: "drawer" });
  const close = () => { bg.remove(); dr.remove(); }; bg.onclick = close; document.body.append(bg, dr);
  dr.innerHTML = `<div class="empty">Lädt …</div>`;
  let u; try { u = await api(`/api/users/${id}`); } catch (e) { dr.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const p = u.profile || {}, unl = p.plan === "unlimited" && (!p.plan_until || new Date(p.plan_until) > new Date());
  dr.innerHTML = `<div class="top"><div><h3>${esc(u.email)}</h3><p class="muted">${esc(p.name || "ohne Namen")}</p></div><button class="x" aria-label="Schließen">✕</button></div>
    <dl class="info"><div><dt>Tarif</dt><dd>${planTag(p)}</dd></div><div><dt>Gekaufte Credits</dt><dd>${p.tokens ?? 0}</dd></div><div><dt>Gesicherte Stencils</dt><dd>${u.stencils}</dd></div>
      <div><dt>Motive genutzt</dt><dd>${u.uses}</dd></div><div><dt>Anmeldung über</dt><dd>${esc(u.provider || "E-Mail")}</dd></div><div><dt>Registriert</dt><dd>${date(u.created)}</dd></div><div><dt>Zuletzt aktiv</dt><dd>${date(u.last)}</dd></div></dl>
    <div class="box"><h4>Credits vergeben</h4>
      <div class="row"><div class="stepper"><button data-d="-1" aria-label="Weniger">−</button><input id="cAmt" type="number" value="5" min="1" max="10000"><button data-d="1" aria-label="Mehr">+</button></div>
        <div class="seg" id="cDir"><button aria-pressed="true" data-v="1">Gutschreiben</button><button aria-pressed="false" data-v="-1">Abziehen</button></div></div>
      <div class="field"><label>Grund (steht im Protokoll)</label><input class="input" id="cWhy" placeholder="z. B. Kulanz nach Support-Anfrage"></div>
      <button class="btn primary" id="cGo">Credits buchen</button></div>
    <div class="box"><h4>Unlimited</h4>
      <div class="seg" id="uMode"><button data-v="free" aria-pressed="${!unl}">Free</button><button data-v="unlimited" aria-pressed="${unl}">Unlimited</button></div>
      <div class="field" id="uUntilF"><label>Bis (leer = unbegrenzt)</label><input class="input" id="uUntil" type="date" value="${p.plan_until ? p.plan_until.slice(0, 10) : ""}"></div>
      <div class="field"><label>Grund (steht im Protokoll)</label><input class="input" id="uWhy" placeholder="z. B. Artist-Partner, Testphase"></div>
      <button class="btn primary" id="uGo">Tarif speichern</button></div>
    <div class="card" style="padding:0;background:none"><h2>Verlauf</h2>${auditTable(u.audit)}</div>`;
  dr.querySelector(".x").onclick = close;
  dr.querySelectorAll(".stepper button").forEach(b => b.onclick = () => { const i = $("#cAmt"); i.value = Math.max(1, (+i.value || 0) + +b.dataset.d); });
  const seg = (sel, cb) => dr.querySelectorAll(sel + " button").forEach(b => b.onclick = () => { dr.querySelectorAll(sel + " button").forEach(x => x.setAttribute("aria-pressed", x === b)); cb?.(b.dataset.v); });
  seg("#cDir"); seg("#uMode", v => { $("#uUntilF").hidden = v !== "unlimited"; }); $("#uUntilF").hidden = !unl;
  $("#cGo").onclick = async () => {
    const dir = +dr.querySelector("#cDir [aria-pressed=true]").dataset.v, n = Math.trunc(+$("#cAmt").value), reason = $("#cWhy").value.trim();
    if (!(n >= 1)) return toast("Bitte eine Menge angeben", true); if (reason.length < 3) return toast("Bitte einen Grund angeben", true);
    if (!await confirmBox(dir > 0 ? "Credits gutschreiben?" : "Credits abziehen?", `${dir > 0 ? "+" : "−"}${n} Credits für <b>${esc(u.email)}</b>.`, "Buchen", dir < 0)) return;
    try { const r = await api(`/api/users/${id}/credits`, { delta: dir * n, reason }); toast(`Gebucht, jetzt ${r.tokens} Credits`); close(); userDrawer(id); if ($("#q")) VIEWS.users(); } catch (e) { toast(e.message, true); }
  };
  $("#uGo").onclick = async () => {
    const plan = dr.querySelector("#uMode [aria-pressed=true]").dataset.v, until = plan === "unlimited" ? $("#uUntil").value : "", reason = $("#uWhy").value.trim();
    if (reason.length < 3) return toast("Bitte einen Grund angeben", true);
    if (!await confirmBox("Tarif ändern?", `<b>${esc(u.email)}</b> bekommt ${plan === "unlimited" ? "Unlimited" + (until ? " bis " + day(until) : " ohne Enddatum") : "wieder Free"}.`, "Speichern")) return;
    try { await api(`/api/users/${id}/plan`, { plan, until: until ? until + "T23:59:59Z" : null, reason }); toast("Tarif gespeichert"); close(); userDrawer(id); } catch (e) { toast(e.message, true); }
  };
}

// ---------- Start ----------
function go(view) {
  document.querySelectorAll("nav [data-view]").forEach(b => b.dataset.view === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  location.hash = view; VIEWS[view](); }
document.querySelectorAll("nav [data-view]").forEach(b => b.onclick = () => go(b.dataset.view));
(async () => {
  try { ME = await api("/api/me"); $("#me").textContent = ME.email;
    $("#conn").innerHTML = `<span class="tag ${ME.supabase ? "ok" : "warn"}">Datenbank</span> <span class="tag ${ME.stripe ? (ME.mode === "live" ? "bad" : "ok") : "warn"}">Stripe${ME.stripe ? (ME.mode === "live" ? " live" : " test") : ""}</span>`; }
  catch { $("#me").textContent = "–"; }
  go(VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : "home");
})();
