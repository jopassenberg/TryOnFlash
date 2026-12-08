// Stencit Admin Center – Oberfläche. Keine Geheimnisse hier: alles Kritische macht der Server (src/worker.js).
const $ = s => document.querySelector(s), main = $("#main");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const date = s => s ? new Date(typeof s === "number" ? s * 1000 : s).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "–";
const day = s => s ? new Date(s).toLocaleDateString("de-DE", { dateStyle: "medium" }) : "–";
const eur = (c, cur = "eur") => c == null ? "–" : (c / 100).toLocaleString("de-DE", { style: "currency", currency: cur.toUpperCase() });
const ACTIONS = { "credits.add": "Credits", "plan.set": "Tarif", "stripe.package.create": "Paket angelegt", "stripe.package.archive": "Paket archiviert",
  "doc.upload": "Dokument hochgeladen", "doc.edit": "Dokument geändert", "doc.trash": "Dokument im Papierkorb", "doc.restore": "Dokument wiederhergestellt" };
const CATS = { gewerbe: "Gewerbe", finanzamt: "Finanzamt", bank: "Bank", zahlungen: "Zahlungen", belege: "Belege", vertraege: "Verträge", rechtliches: "Rechtliches", app: "App & Marke", sonstiges: "Sonstiges" };
const size = n => n > 1048576 ? (n / 1048576).toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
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
    const name = (ME?.email || "").split("@")[0], hi = name && !/^(studio|admin|info|hallo)$/i.test(name) ? `Hallo, ${esc(name[0].toUpperCase() + name.slice(1))}` : "Hallo";
    main.innerHTML = `<div class="head"><div><p class="hello">${hi}</p><h1>Wie es Stencit gerade geht</h1></div></div>${setupHint()}<div class="kpis" id="kpis"></div>
      <div class="grid2"><div class="card"><div><h2>Neue Nutzer</h2><p class="sub">Jeder Punkt ist ein Tag, je heller, desto mehr Anmeldungen</p></div><div id="dots"><div class="empty">Lädt …</div></div></div>
      <div class="card"><h2>Letzte Änderungen</h2><div id="last"></div></div></div>`;
    try {
      const s = await api("/api/stats");
      $("#kpis").innerHTML = [["Nutzer gesamt", s.users], ["Neu in 7 Tagen", s.new7], ["Unlimited", s.unlimited], ["Mit gekauften Credits", s.withTokens], ["Motive diesen Monat", s.usesThisMonth]]
        .map(([t, v], i) => `<div class="kpi"><span>${i === 1 ? "<i></i>" : ""}${t}</span><b>${(v ?? 0).toLocaleString("de-DE")}</b></div>`).join("");
      $("#dots").innerHTML = dotMonths(s.daily || {});
    } catch (e) { $("#kpis").innerHTML = `<div class="empty">${esc(e.message)}</div>`; $("#dots").innerHTML = ""; }
    try { const { audit } = await api("/api/audit"); $("#last").innerHTML = auditList(audit.slice(0, 6)); } catch (e) { $("#last").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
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
          <div class="field"><label>Endpreis in €</label><input class="input" id="pAmount" type="number" min=".5" step=".01" value="4.99" style="width:140px"></div>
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

  async docs() {
    const st = { cat: "", year: "", q: "", trash: false };
    main.innerHTML = `<div class="head"><div><h1>Dokumente</h1><p>Alles Wichtige zu Stencit an einem Ort: Gewerbe, Finanzamt, Bank, Verträge, Belege</p></div>
      <div class="row"><input class="input" id="dq" placeholder="Suchen: Titel, Notiz, Stichwort" style="width:min(300px,100%)" autocomplete="off">
      <button class="btn primary" id="dUp">Hochladen</button><input type="file" id="dFile" multiple accept="application/pdf,image/jpeg,image/png,image/webp" hidden></div></div>${setupHint()}
      <div class="row" style="justify-content:space-between"><div class="chips" id="dCats"></div>
        <div class="row"><select class="input" id="dYear" style="height:34px;border-radius:var(--r-in)"><option value="">Alle Jahre</option></select>
        <button class="chip" id="dTrash" aria-pressed="false">Papierkorb</button></div></div>
      <div class="card drop" id="dDrop"><div id="dList"><div class="empty">Lädt …</div></div>
        <p class="hint">Dateien einfach hierher ziehen. PDF, JPG, PNG oder WebP bis 25 MB. Kategorie und Datum werden aus dem Dateinamen erkannt (z. B. „2026-11-24 Finanzamt Steuernummer.pdf“).</p></div>`;
    const load = async () => {
      const qs = new URLSearchParams({ q: st.q, cat: st.cat, year: st.year, trash: st.trash ? "1" : "" });
      try { const r = await api("/api/docs?" + qs);
        $("#dCats").innerHTML = [["", "Alle", r.total], ...Object.entries(CATS).map(([k, v]) => [k, v, r.counts[k] || 0])].filter(([k, , n]) => !k || n || k === st.cat)
          .map(([k, v, n]) => `<button class="chip" data-c="${k}" aria-pressed="${st.cat === k}">${esc(v)} <small>${n}</small></button>`).join("");
        $("#dCats").querySelectorAll("[data-c]").forEach(b => b.onclick = () => { st.cat = b.dataset.c; load(); });
        $("#dYear").innerHTML = `<option value="">Alle Jahre</option>` + r.years.map(y => `<option ${String(y) === st.year ? "selected" : ""}>${y}</option>`).join("");
        $("#dList").innerHTML = r.docs.length ? `<div class="docs">${r.docs.map(docRow).join("")}</div>`
          : `<div class="empty">${st.trash ? "Papierkorb ist leer" : st.q || st.cat || st.year ? "Nichts gefunden" : "Noch keine Dokumente. Zieh Dateien hierher oder tippe auf „Hochladen“."}</div>`;
        $("#dList").querySelectorAll("[data-doc]").forEach(b => b.onclick = () => docDrawer(r.docs.find(d => d.id === b.dataset.doc), load));
      } catch (e) { $("#dList").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    };
    let t = 0; $("#dq").oninput = () => { clearTimeout(t); t = setTimeout(() => { st.q = $("#dq").value.trim(); load(); }, 300); };
    $("#dYear").onchange = () => { st.year = $("#dYear").value; load(); };
    $("#dTrash").onclick = () => { st.trash = !st.trash; $("#dTrash").setAttribute("aria-pressed", st.trash); load(); };
    $("#dUp").onclick = () => $("#dFile").click(); $("#dFile").onchange = () => { uploadSheet([...$("#dFile").files], load); $("#dFile").value = ""; };
    const dz = $("#dDrop"); let n = 0;
    dz.ondragenter = e => { e.preventDefault(); n++; dz.classList.add("over"); }; dz.ondragover = e => e.preventDefault();
    dz.ondragleave = () => { if (--n <= 0) { n = 0; dz.classList.remove("over"); } };
    dz.ondrop = e => { e.preventDefault(); n = 0; dz.classList.remove("over"); const f = [...e.dataTransfer.files]; if (f.length) uploadSheet(f, load); };
    load();
  },

  async audit() {
    main.innerHTML = `<div class="head"><div><h1>Protokoll</h1><p>Jede Änderung im Admin Center. Einträge lassen sich nicht ändern oder löschen.</p></div></div><div class="card"><div id="au"><div class="empty">Lädt …</div></div></div>`;
    try { const { audit } = await api("/api/audit"); $("#au").innerHTML = auditTable(audit); } catch (e) { $("#au").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  },
};

// Punktraster: 3 Monate, je Monat eine Reihe mit einem Punkt pro Tag
function dotMonths(daily) {
  const now = new Date(), max = Math.max(1, ...Object.values(daily));
  return [2, 1, 0].map(back => {
    const m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)), days = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0)).getUTCDate();
    let sum = 0; const dots = Array.from({ length: 31 }, (_, i) => {
      if (i >= days) return `<i class="off"></i>`;
      const key = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), i + 1)).toISOString().slice(0, 10), n = daily[key] || 0; sum += n;
      const lvl = n ? Math.min(3, 1 + Math.floor((n / max) * 2.999)) : 0;
      return `<i class="${lvl ? "l" + lvl : ""}" title="${day(key)}: ${n}"></i>`;
    }).join("");
    return `<div class="dots-month"><div class="dots-head"><span>${m.toLocaleDateString("de-DE", { month: "long", year: "numeric", timeZone: "UTC" })}</span><b>${sum.toLocaleString("de-DE")}</b></div><div class="dots">${dots}</div></div>`;
  }).join("");
}
const auditList = list => list?.length ? `<dl class="info">${list.map(a => `<div><dt>${esc(ACTIONS[a.action] || a.action)}<br><span class="hint">${date(a.created_at)}</span></dt><dd class="muted" style="max-width:60%">${auditText(a)}</dd></div>`).join("")}</dl>` : `<div class="empty">Noch keine Einträge</div>`;
const planTag = u => u.plan === "unlimited" && (!u.plan_until || new Date(u.plan_until) > new Date()) ? `<span class="tag dark">Unlimited${u.plan_until ? " bis " + day(u.plan_until) : ""}</span>` : `<span class="tag">Free</span>`;
function auditText(a) {
  const d = a.details || {};
  if (a.action === "credits.add") return `${d.delta > 0 ? "+" : ""}${d.delta} Credits (jetzt ${d.tokens_after})${d.reason ? " · " + esc(d.reason) : ""}`;
  if (a.action === "plan.set") return `${d.plan === "unlimited" ? "Unlimited" + (d.until ? " bis " + day(d.until) : "") : "Free"}${d.reason ? " · " + esc(d.reason) : ""}`;
  if (a.action.startsWith("doc.")) return `${esc(d.title || "")}${d.category ? " · " + esc(CATS[d.category] || d.category) : ""}`;
  if (a.action.startsWith("stripe.package")) return `${esc(d.name || a.target)}${d.credits ? " · " + d.credits + " Credits · " + eur(d.amount) : ""}`;
  return esc(JSON.stringify(d));
}
const auditTable = list => list?.length ? `<table><thead><tr><th>Zeit</th><th>Wer</th><th>Was</th><th>Details</th></tr></thead><tbody>${list.map(a => `
  <tr style="cursor:default"><td class="muted">${date(a.created_at)}</td><td class="muted">${esc(a.actor)}</td><td>${esc(ACTIONS[a.action] || a.action)}</td><td>${auditText(a)}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">Noch keine Einträge</div>`;

// ---------- Dokumente: Zeile, Hochladen, Detail ----------
const docRow = d => `<button class="doc" data-doc="${d.id}"><span class="dic ${d.mime === "application/pdf" ? "pdf" : ""}">${d.mime === "application/pdf" ? "PDF" : "BILD"}</span>
  <span><b>${esc(d.title)}</b><span class="meta"><span class="tag">${esc(CATS[d.category] || d.category)}</span>${d.doc_date ? `<span>${day(d.doc_date)}</span>` : ""}${d.tags.map(x => `<span>#${esc(x)}</span>`).join("")}</span></span>
  <span class="muted hide-sm" style="font-size:13px">${size(d.size)}</span></button>`;
// Aus dem Dateinamen raten: Datum, Kategorie, Titel
const KEYS = [["finanzamt", /finanzamt|steuer|elster|ust|umsatzsteuer|fragebogen/i], ["gewerbe", /gewerbe|ihk|handelsregister|anmeldung/i], ["bank", /bank|konto|iban|kontoauszug|qonto|kontist|n26|sparkasse/i],
  ["zahlungen", /stripe|paypal|zahlungsanbieter|auszahlung/i], ["belege", /rechnung|beleg|quittung|invoice|receipt/i], ["vertraege", /vertrag|vereinbarung|agreement|kündigung/i],
  ["rechtliches", /agb|datenschutz|impressum|marke|dpma|euipo|recht|dsgvo/i], ["app", /app|stencit|logo|design|apple|google play|domain/i]];
function guess(name) {
  let base = name.replace(/\.[a-z0-9]+$/i, ""), date = "";
  const m1 = base.match(/(20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])/), m2 = base.match(/(0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.(20\d{2})/);
  if (m1) { date = `${m1[1]}-${m1[2]}-${m1[3]}`; base = base.replace(m1[0], ""); } else if (m2) { date = `${m2[3]}-${m2[2].padStart(2, "0")}-${m2[1].padStart(2, "0")}`; base = base.replace(m2[0], ""); }
  const cat = (KEYS.find(([, re]) => re.test(name)) || ["sonstiges"])[0];
  const title = base.replace(/[_]+/g, " ").replace(/^\s*\d{1,2}\s+/, "").replace(/\s{2,}/g, " ").replace(/^[\s–-]+|[\s–-]+$/g, "") || name;
  return { title, cat, date };
}
const catOpts = sel => Object.entries(CATS).map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(v)}</option>`).join("");
function uploadSheet(files, done) {
  const ok = files.filter(f => /^(application\/pdf|image\/(jpeg|png|webp))$/.test(f.type) && f.size <= 25 * 1048576), skipped = files.length - ok.length;
  if (!ok.length) return toast("Nur PDF, JPG, PNG oder WebP bis 25 MB", true);
  const bg = Object.assign(document.createElement("div"), { className: "modal-bg" });
  bg.innerHTML = `<div class="modal" style="width:min(640px,100%)" role="dialog" aria-label="Hochladen"><h3>${ok.length} ${ok.length === 1 ? "Datei" : "Dateien"} hochladen</h3>
    ${skipped ? `<p>${skipped} übersprungen (falsches Format oder größer als 25 MB).</p>` : ""}
    <div class="up-list">${ok.map((f, i) => { const g = guess(f.name); return `<div class="up" data-i="${i}"><span class="name">${esc(f.name)} · ${size(f.size)}</span>
      <div class="field"><label>Titel</label><input class="input" data-k="title" value="${esc(g.title)}"></div>
      <div class="field"><label>Kategorie</label><select class="input" data-k="category">${catOpts(g.cat)}</select></div>
      <div class="field"><label>Datum</label><input class="input" type="date" data-k="doc_date" value="${g.date}"></div><span class="st"></span></div>`; }).join("")}</div>
    <div class="row" style="justify-content:flex-end"><button class="btn outline" data-n>Abbrechen</button><button class="btn primary" data-y>Hochladen</button></div></div>`;
  document.body.append(bg); const close = () => bg.remove();
  bg.querySelector("[data-n]").onclick = close;
  bg.querySelector("[data-y]").onclick = async e => {
    e.target.disabled = true; bg.querySelector("[data-n]").disabled = true; let good = 0;
    for (const [i, f] of ok.entries()) {
      const row = bg.querySelector(`.up[data-i="${i}"]`), fd = new FormData(); fd.append("file", f);
      row.querySelectorAll("[data-k]").forEach(x => fd.append(x.dataset.k, x.value)); row.querySelector(".st").textContent = "Lädt hoch …";
      try { const r = await fetch("/api/docs", { method: "POST", headers: { "X-Stencit-Admin": "1" }, body: fd }), j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `Fehler ${r.status}`); row.classList.add("done"); row.querySelector(".st").textContent = "Fertig"; good++;
      } catch (er) { row.querySelector(".st").innerHTML = `<span style="color:var(--accent)">${esc(er.message)}</span>`; }
    }
    toast(`${good} von ${ok.length} hochgeladen`, good < ok.length); done();
    if (good === ok.length) close(); else { bg.querySelector("[data-n]").disabled = false; bg.querySelector("[data-n]").textContent = "Schließen"; }
  };
}
function docDrawer(d, reload) {
  const bg = Object.assign(document.createElement("div"), { className: "drawer-bg" }), dr = Object.assign(document.createElement("aside"), { className: "drawer" });
  const close = () => { bg.remove(); dr.remove(); }; bg.onclick = close; document.body.append(bg, dr);
  const src = `/api/docs/${d.id}/file`;
  dr.style.width = "min(640px, calc(100vw - 24px))";
  dr.innerHTML = `<div class="top"><div><h3>${esc(d.title)}</h3><p class="muted">${esc(CATS[d.category] || d.category)}${d.doc_date ? " · " + day(d.doc_date) : ""} · ${size(d.size)}</p></div><button class="x" aria-label="Schließen">✕</button></div>
    ${d.mime === "application/pdf" ? `<iframe class="preview" src="${src}" title="Vorschau"></iframe>` : `<img class="preview" src="${src}" alt="">`}
    <div class="row"><a class="btn secondary" href="${src}" target="_blank" rel="noopener">In neuem Tab öffnen</a><a class="btn secondary" href="${src}?download=1">Herunterladen</a></div>
    <div class="box"><h4>Angaben</h4>
      <div class="field"><label>Titel</label><input class="input" id="eT" value="${esc(d.title)}"></div>
      <div class="row"><div class="field" style="flex:1"><label>Kategorie</label><select class="input" id="eC">${catOpts(d.category)}</select></div>
        <div class="field" style="flex:1"><label>Datum auf dem Dokument</label><input class="input" id="eD" type="date" value="${d.doc_date || ""}"></div></div>
      <div class="field"><label>Stichwörter (mit Komma)</label><input class="input" id="eG" value="${esc(d.tags.join(", "))}" placeholder="z. B. steuernummer, 2026"></div>
      <div class="field"><label>Notiz</label><textarea class="input" id="eN" rows="3" style="height:auto;padding:10px 14px;resize:vertical">${esc(d.notes)}</textarea></div>
      <button class="btn primary" id="eSave">Speichern</button></div>
    <dl class="info"><div><dt>Hochgeladen</dt><dd>${date(d.created_at)}</dd></div><div><dt>Von</dt><dd>${esc(d.created_by)}</dd></div></dl>
    ${d.deleted_at ? `<button class="btn secondary" id="eRest">Wiederherstellen</button>` : `<button class="btn danger" id="eDel">In den Papierkorb</button>`}`;
  dr.querySelector(".x").onclick = close;
  $("#eSave").onclick = async () => {
    try { await api(`/api/docs/${d.id}`, { title: $("#eT").value, category: $("#eC").value, doc_date: $("#eD").value, tags: $("#eG").value, notes: $("#eN").value });
      toast("Gespeichert"); close(); reload(); } catch (e) { toast(e.message, true); }
  };
  const mv = async (what, msg) => { try { await api(`/api/docs/${d.id}/${what}`, {}); toast(msg); close(); reload(); } catch (e) { toast(e.message, true); } };
  if ($("#eDel")) $("#eDel").onclick = async () => { if (await confirmBox("In den Papierkorb?", `„${esc(d.title)}“ wird ausgeblendet. Im Papierkorb kannst du es jederzeit wiederherstellen.`, "In den Papierkorb", true)) mv("trash", "Im Papierkorb"); };
  if ($("#eRest")) $("#eRest").onclick = () => mv("restore", "Wiederhergestellt");
}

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
  const b = document.querySelector(`nav [data-view="${view}"]`); $("#crumb").innerHTML = b ? b.innerHTML : "";
  location.hash = view; VIEWS[view](); }
document.querySelectorAll("nav [data-view]").forEach(b => b.onclick = () => go(b.dataset.view));
(async () => {
  try { ME = await api("/api/me"); $("#me").textContent = ME.email;
    $("#conn").innerHTML = `<span class="tag ${ME.supabase ? "ok" : "warn"}">Datenbank</span> <span class="tag ${ME.stripe ? (ME.mode === "live" ? "bad" : "ok") : "warn"}">Stripe${ME.stripe ? (ME.mode === "live" ? " live" : " test") : ""}</span>`; }
  catch { $("#me").textContent = "–"; }
  go(VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : "home");
})();
