// Stencit Admin Center – Oberfläche. Keine Geheimnisse hier: alles Kritische macht der Server (src/worker.js).
const $ = s => document.querySelector(s), main = $("#main");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const date = s => s ? new Date(typeof s === "number" ? s * 1000 : s).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" }) : "–";
const day = s => s ? new Date(s).toLocaleDateString("de-DE", { dateStyle: "medium" }) : "–";
const eur = (c, cur = "eur") => c == null ? "–" : (c / 100).toLocaleString("de-DE", { style: "currency", currency: cur.toUpperCase() });
const ACTIONS = { "credits.add": "Credits", "plan.set": "Tarif", "stripe.package.create": "Paket angelegt", "stripe.package.archive": "Paket archiviert",
  "credits.purchase": "Kauf", "credits.refund": "Erstattung", "doc.upload": "Dokument hochgeladen", "doc.edit": "Dokument geändert", "doc.trash": "Dokument im Papierkorb", "doc.restore": "Dokument wiederhergestellt" };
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
const num = n => (n ?? 0).toLocaleString("de-DE");
const STATUS = { active: "Aktiv", idle: "Ruhend", inactive: "Inaktiv", unconfirmed: "Unbestätigt" };
const STATUS_HINT = { active: "in den letzten 30 Tagen angemeldet oder etwas gemacht", idle: "seit 1 bis 6 Monaten nichts mehr", inactive: "seit über 6 Monaten nichts mehr", unconfirmed: "E-Mail eingegeben, aber nie bestätigt" };
const statusTag = s => `<span class="status" title="${esc(STATUS_HINT[s] || "")}"><i class="dot ${s}"></i>${STATUS[s] || s}</span>`;
function rel(ts) { // „vor 3 Tagen“
  if (!ts) return "–"; const d = (Date.now() - new Date(ts)) / 1000;
  if (d < 60) return "gerade eben"; if (d < 3600) return `vor ${Math.floor(d / 60)} Min.`; if (d < 86400) return `vor ${Math.floor(d / 3600)} Std.`;
  const days = Math.floor(d / 86400); if (days < 31) return days === 1 ? "gestern" : `vor ${days} Tagen`;
  const mo = Math.floor(days / 30.4); return mo < 12 ? `vor ${mo} ${mo === 1 ? "Monat" : "Monaten"}` : `vor ${Math.floor(mo / 12)} ${mo < 24 ? "Jahr" : "Jahren"}`;
}
const avatar = (u, lg) => `<span class="av${lg ? " lg" : ""}">${u.avatar ? `<img src="/api/users/${u.id}/avatar" alt="" loading="lazy">` : ""}${esc((u.name || u.email || "?").trim()[0] || "?")}</span>`;
const stat = (label, v, dot = "", sub = "") => `<div class="stat"><span>${dot ? `<i class="dot ${dot}"></i>` : ""}${label}</span><b>${typeof v === "number" ? num(v) : v}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
const card = (title, inner, more = "") => `<div class="card"><div class="card-h"><h2>${title}</h2>${more}</div>${inner}</div>`;
// Kennzahl-Kachel: Zahl oben, Icon (oder Ampelpunkt) und Beschriftung unten
const tile = (v, label, icon, goTo = "", dot = "") => `<${goTo ? `button data-go="${goTo}"` : "div"} class="tile"><b>${typeof v === "number" ? num(v) : v}</b>
  <span>${dot ? `<i class="dot ${dot}"></i>` : `<svg class="ic"><use href="#i-${icon}"/></svg>`}${label}</span></${goTo ? "button" : "div"}>`;
const AICON = a => a.startsWith("doc.") ? "document" : a.startsWith("stripe") || a === "plan.set" || a === "credits.purchase" || a === "credits.refund" ? "card" : a === "credits.add" ? "data" : "time";
const feed = list => list?.length ? `<div class="feed">${list.map(a => `<div class="fi"><span class="fic"><svg class="ic"><use href="#i-${AICON(a.action)}"/></svg></span>
  <span><b>${auditText(a) || esc(ACTIONS[a.action] || a.action)}</b><small>${esc(ACTIONS[a.action] || a.action)} · ${date(a.created_at)}</small></span></div>`).join("")}</div>` : `<div class="empty">Noch keine Einträge</div>`;
const err = e => `<div class="empty">${esc(e.message)}</div>`;

// ---------- Ansichten ----------
const VIEWS = {
  async home() {
    main.innerHTML = `<div class="head"><h1>Übersicht</h1></div><div class="tiles" id="tiles">${Array(6).fill(`<div class="tile"></div>`).join("")}</div>
      <section class="sec"><div class="sec-h"><h2>Neue Nutzer</h2><span class="hint">ein Feld = ein Tag</span></div><div id="dots"></div></section>
      <section class="sec"><div class="sec-h"><h2>Letzte Änderungen</h2><button class="more" data-go="audit">Alle<svg class="ic"><use href="#i-chevron--right"/></svg></button></div><div id="last"></div></section>`;
    const bindGo = root => root.querySelectorAll("[data-go]").forEach(b => b.onclick = () => go(b.dataset.go));
    bindGo(main);
    try {
      const s = await api("/api/stats"), b = s.byStatus || {}, v = s.visitors;
      $("#tiles").innerHTML = [
        tile(s.users, "Nutzer", "user", "users"), tile(b.active || 0, "Aktiv", "", "users/active", "active"), tile(b.unconfirmed || 0, "Unbestätigt", "", "users/unconfirmed", "unconfirmed"),
        tile(v ? v.today : "–", "Besucher heute", "chart", "site"), tile(v ? v.week : "–", "Besucher 7 Tage", "chart", "site"), tile(s.usesThisMonth, "Motive im Monat", "data"),
      ].join("");
      bindGo($("#tiles"));
      $("#dots").innerHTML = dotMonths(s.daily || {}); bindTips($("#dots"));
    } catch (e) { $("#tiles").innerHTML = err(e); }
    try { const { audit } = await api("/api/audit"); $("#last").innerHTML = feed(audit.slice(0, 6)); } catch (e) { $("#last").innerHTML = err(e); }
  },

  async site() {
    const st = { days: +(sessionStorage.getItem("site-days") || 30), path: sessionStorage.getItem("site-path") || "" };
    main.innerHTML = `<div class="head"><h1>Website</h1><div class="row"><select class="chip" id="page" aria-label="Seite"><option value="">Alle Seiten</option></select>
      <div class="seg" id="range">${[[1, "Heute"], [7, "7 Tage"], [30, "30 Tage"], [90, "90 Tage"]].map(([d, t]) => `<button data-d="${d}" aria-pressed="${d === st.days}">${t}</button>`).join("")}</div></div></div>
      <div id="site"><div class="empty">Lädt …</div></div>`;
    $("#range").querySelectorAll("button").forEach(b => b.onclick = () => { st.days = +b.dataset.d; sessionStorage.setItem("site-days", st.days); $("#range").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b)); load(); });
    $("#page").onchange = () => { st.path = $("#page").value; sessionStorage.setItem("site-path", st.path); load(); };
    const load = async () => {
      try { const r = await api(`/api/site?days=${st.days}&path=${encodeURIComponent(st.path)}`);
        const opts = r.pages.some(p => p.k === st.path) || !st.path ? r.pages : [...r.pages, { k: st.path, n: 0 }];
        $("#page").innerHTML = `<option value="">Alle Seiten</option>` + opts.map(p => `<option value="${esc(p.k)}" ${p.k === st.path ? "selected" : ""}>${esc(pageName(p.k))} · ${num(p.n)}</option>`).join("");
        $("#site").innerHTML = siteHTML(r); bindTips($("#site")); }
      catch (e) { $("#site").innerHTML = `<div class="card">${err(e)}</div>`; }
    };
    load();
  },

  async users(filter) {
    const st = { s: filter || sessionStorage.getItem("users-status") || "", q: "" }; let data = null;
    main.innerHTML = `<div class="head"><h1>Nutzer</h1><label class="search"><svg class="ic"><use href="#i-search"/></svg><input class="input" id="q" placeholder="E-Mail, Name oder ID" autocomplete="off"></label></div>
      <div class="toolbar"><div class="chips" id="uChips"></div></div>
      <div class="card"><div id="list"><div class="empty">Lädt …</div></div></div>`;
    const render = () => {
      const c = data.counts;
      $("#uChips").innerHTML = [["", "Alle", c.all], ...["active", "idle", "inactive", "unconfirmed"].map(k => [k, STATUS[k], c[k] || 0])]
        .map(([k, t, n]) => `<button class="chip" data-s="${k}" aria-pressed="${st.s === k}" title="${esc(STATUS_HINT[k] || "")}">${k ? `<i class="dot ${k}"></i>` : ""}${t} <small>${num(n)}</small></button>`).join("");
      $("#uChips").querySelectorAll("[data-s]").forEach(b => b.onclick = () => { st.s = b.dataset.s; sessionStorage.setItem("users-status", st.s); render(); });
      const list = data.users.filter(u => !st.s || u.status === st.s);
      $("#list").innerHTML = list.length ? `<div class="tbl"><table><thead><tr><th>Person</th><th>Status</th><th class="hide-sm">Tarif</th><th class="num hide-sm">Credits</th><th class="num hide-sm">Motive</th><th class="hide-sm">Zuletzt aktiv</th><th class="hide-sm">Registriert</th></tr></thead><tbody>${list.map(u => `
        <tr class="link" data-id="${u.id}"><td><div class="person">${avatar(u)}<span><b>${esc(u.email)}</b>${u.name ? `<small>${esc(u.name)}</small>` : ""}</span></div></td>
        <td>${statusTag(u.status)}</td><td class="hide-sm">${planTag(u)}</td><td class="num hide-sm">${num(u.tokens)}</td><td class="num hide-sm muted">${num(u.uses)}</td>
        <td class="hide-sm muted" title="${date(u.lastActive)}">${rel(u.lastActive)}</td><td class="hide-sm muted">${day(u.created)}</td></tr>`).join("")}</tbody></table></div>`
        : `<div class="empty">Keine Nutzer gefunden</div>`;
      $("#list").querySelectorAll("tr[data-id]").forEach(tr => tr.onclick = () => go("user/" + tr.dataset.id));
    };
    let t = 0; const load = async () => { try { data = await api("/api/users?q=" + encodeURIComponent(st.q)); render(); } catch (e) { $("#list").innerHTML = err(e); } };
    $("#q").oninput = () => { clearTimeout(t); t = setTimeout(() => { st.q = $("#q").value.trim(); load(); }, 300); };
    load();
  },

  async user(id) { return userPage(id); },

  async packages() {
    main.innerHTML = `<div class="head"><h1>Credits &amp; Pakete</h1><span class="tag ${ME?.mode === "live" ? "bad" : "warn"}">${ME?.stripe ? (ME.mode === "live" ? "Stripe Live" : "Stripe Testmodus") : "Stripe nicht verbunden"}</span></div>
      <div class="card"><div class="card-h"><h2>Aktive Pakete</h2></div><div id="pk"><div class="empty">Lädt …</div></div></div>
      <div class="card"><div class="card-h"><h2>Neues Paket</h2></div>
        <div class="row" style="align-items:end">
          <div class="field" style="flex:2;min-width:180px"><label>Name (sieht der Kunde)</label><input class="input" id="pName" placeholder="10 Credits"></div>
          <div class="field"><label>Credits</label><input class="input" id="pCredits" type="number" min="1" max="1000" value="10" style="width:110px"></div>
          <div class="field"><label>Endpreis in €</label><input class="input" id="pAmount" type="number" min=".5" step=".01" value="4.99" style="width:140px"></div>
          <button class="btn primary" id="pCreate">Anlegen</button></div></div>`;
    const load = async () => { try { const { packages } = await api("/api/stripe/packages");
      $("#pk").innerHTML = packages.length ? `<div class="tbl"><table><thead><tr><th>Name</th><th class="num">Credits</th><th class="num">Preis</th><th class="num hide-sm">Pro Credit</th><th class="hide-sm">Stripe-ID</th><th></th></tr></thead><tbody>${packages.map(x => `
        <tr><td>${esc(x.name)}</td><td class="num">${x.credits}</td><td class="num">${eur(x.price?.amount, x.price?.currency)}</td><td class="num hide-sm muted">${x.price ? eur(Math.round(x.price.amount / x.credits)) : "–"}</td><td class="hide-sm muted">${esc(x.id)}</td><td style="text-align:right"><button class="btn danger" data-arch="${esc(x.id)}" data-name="${esc(x.name)}">Archivieren</button></td></tr>`).join("")}</tbody></table></div>`
        : `<div class="empty">Noch keine Pakete</div>`;
      $("#pk").querySelectorAll("[data-arch]").forEach(b => b.onclick = async e => { e.stopPropagation();
        if (!await confirmBox("Paket archivieren?", `„${esc(b.dataset.name)}“ ist danach nicht mehr kaufbar. Bereits gekaufte Credits bleiben.`, "Archivieren", true)) return;
        try { await api(`/api/stripe/packages/${b.dataset.arch}/archive`, {}); toast("Paket archiviert"); load(); } catch (er) { toast(er.message, true); } });
    } catch (e) { $("#pk").innerHTML = err(e); } };
    $("#pCreate").onclick = async () => {
      const name = $("#pName").value.trim() || `${$("#pCredits").value} Credits`, credits = +$("#pCredits").value, amount = +$("#pAmount").value;
      if (!await confirmBox("Paket anlegen?", `<b>${esc(name)}</b>: ${credits} Credits für ${eur(Math.round(amount * 100))} in ${ME?.mode === "live" ? "<b>Stripe Live</b> (echte Zahlungen)" : "Stripe Testmodus"}.`, "Anlegen")) return;
      try { await api("/api/stripe/packages", { name, credits, amount }); toast("Paket angelegt"); load(); } catch (e) { toast(e.message, true); }
    };
    load();
  },

  async payments() {
    main.innerHTML = `<div class="head"><h1>Zahlungen</h1></div><div class="card"><div id="pay"><div class="empty">Lädt …</div></div></div>`;
    try { const { payments } = await api("/api/stripe/payments");
      $("#pay").innerHTML = payments.length ? `<div class="tbl"><table><thead><tr><th>Datum</th><th>E-Mail</th><th class="num">Betrag</th><th>Status</th></tr></thead><tbody>${payments.map(x => `
        <tr><td class="muted">${date(x.created)}</td><td>${esc(x.email || "–")}</td><td class="num">${eur(x.amount, x.currency)}</td><td>${x.status === "paid" ? '<span class="tag ok">bezahlt</span>' : `<span class="tag">${esc(x.status)}</span>`}</td></tr>`).join("")}</tbody></table></div>`
        : `<div class="empty">Noch keine Zahlungen</div>`;
    } catch (e) { $("#pay").innerHTML = err(e); }
  },

  async docs() {
    const st = { cat: "", year: "", q: "", trash: false };
    main.innerHTML = `<div class="head"><h1>Dokumente</h1>
      <div class="row"><label class="search"><svg class="ic"><use href="#i-search"/></svg><input class="input" id="dq" placeholder="Titel, Notiz, Stichwort" autocomplete="off"></label>
      <button class="btn primary" id="dUp"><svg class="ic"><use href="#i-upload"/></svg>Hochladen</button><input type="file" id="dFile" multiple accept="application/pdf,image/jpeg,image/png,image/webp" hidden></div></div>
      <div class="toolbar"><div class="chips" id="dCats"></div>
        <div class="row"><select class="chip" id="dYear"><option value="">Alle Jahre</option></select>
        <button class="chip" id="dTrash" aria-pressed="false"><svg class="ic" style="width:15px;height:15px"><use href="#i-trash-can"/></svg>Papierkorb</button></div></div>
      <div class="drop" id="dDrop"><button class="dropzone" id="dZone" type="button"><svg class="ic"><use href="#i-upload"/></svg>
        <span><b>Dateien hierher ziehen</b><small>oder klicken zum Auswählen · PDF, JPG, PNG, WebP</small></span></button>
        <div class="card"><div id="dList"><div class="empty">Lädt …</div></div></div></div>`;
    const load = async () => {
      const qs = new URLSearchParams({ q: st.q, cat: st.cat, year: st.year, trash: st.trash ? "1" : "" });
      try { const r = await api("/api/docs?" + qs);
        $("#dCats").innerHTML = [["", "Alle", r.total], ...Object.entries(CATS).map(([k, v]) => [k, v, r.counts[k] || 0])].filter(([k, , n]) => !k || n || k === st.cat)
          .map(([k, v, n]) => `<button class="chip" data-c="${k}" aria-pressed="${st.cat === k}">${esc(v)} <small>${n}</small></button>`).join("");
        $("#dCats").querySelectorAll("[data-c]").forEach(b => b.onclick = () => { st.cat = b.dataset.c; load(); });
        $("#dYear").innerHTML = `<option value="">Alle Jahre</option>` + r.years.map(y => `<option ${String(y) === st.year ? "selected" : ""}>${y}</option>`).join("");
        $("#dList").innerHTML = r.docs.length ? `<div class="docs">${r.docs.map(docRow).join("")}</div>`
          : `<div class="empty">${st.trash ? "Papierkorb ist leer" : st.q || st.cat || st.year ? "Nichts gefunden" : "Noch keine Dokumente"}</div>`;
        $("#dList").querySelectorAll("[data-doc]").forEach(b => b.onclick = () => docDrawer(r.docs.find(d => d.id === b.dataset.doc), load));
      } catch (e) { $("#dList").innerHTML = err(e); }
    };
    let t = 0; $("#dq").oninput = () => { clearTimeout(t); t = setTimeout(() => { st.q = $("#dq").value.trim(); load(); }, 300); };
    $("#dYear").onchange = () => { st.year = $("#dYear").value; load(); };
    $("#dTrash").onclick = () => { st.trash = !st.trash; $("#dTrash").setAttribute("aria-pressed", st.trash); load(); };
    $("#dUp").onclick = $("#dZone").onclick = () => $("#dFile").click(); $("#dFile").onchange = () => { uploadSheet([...$("#dFile").files], load); $("#dFile").value = ""; };
    const dz = $("#dDrop"); let n = 0;
    dz.ondragenter = e => { e.preventDefault(); n++; dz.classList.add("over"); }; dz.ondragover = e => e.preventDefault();
    dz.ondragleave = () => { if (--n <= 0) { n = 0; dz.classList.remove("over"); } };
    dz.ondrop = e => { e.preventDefault(); n = 0; dz.classList.remove("over"); const f = [...e.dataTransfer.files]; if (f.length) uploadSheet(f, load); };
    load();
  },

  async audit() {
    main.innerHTML = `<div class="head"><h1>Protokoll</h1></div><div class="card"><div id="au"><div class="empty">Lädt …</div></div></div>`;
    try { const { audit } = await api("/api/audit"); $("#au").innerHTML = auditTable(audit); } catch (e) { $("#au").innerHTML = err(e); }
  },
};

// ---------- Website: Diagramm, Schritte, Top-Listen ----------
const STEPS = { pageview: "Seite geöffnet", photo: "Foto geladen", scan: "Scan gestartet", motif: "Motiv geladen", tattoo: "Tattoo gestochen", flash_save: "Flash gespeichert",
  share: "Link geteilt", print: "Drucken geöffnet", account_open: "Anmelden geöffnet", login: "Angemeldet", limit: "Gratis-Limit erreicht", waitlist_join: "Warteliste" };
const PAGES = { "/": "Startseite / App", "/privacy": "Datenschutz", "/impressum": "Impressum", "/f/…": "Geteilte Links", "/share": "Geteilte Links" };
const pageName = k => PAGES[k] ? `${PAGES[k]} (${k})` : k;
const REGION = (() => { try { return new Intl.DisplayNames(["de"], { type: "region" }); } catch { return null; } })();
const LANG = (() => { try { return new Intl.DisplayNames(["de"], { type: "language" }); } catch { return null; } })();
const nice = { country: k => { try { return REGION?.of(k.toUpperCase()) || k; } catch { return k; } }, lang: k => { try { return LANG?.of(k) || k; } catch { return k; } } };
function siteHTML(r) {
  const days = []; for (let i = r.days - 1; i >= 0; i--) days.push(new Date(Date.now() - i * 864e5).toISOString().slice(0, 10));
  const by = Object.fromEntries(r.series.map(x => [x.day, x])), max = Math.max(1, ...r.series.map(x => x.visitors));
  const chart = r.days === 1 ? "" : card("Besucher pro Tag", `<div class="chart">${days.map(d => { const v = by[d]?.visitors || 0;
      return `<div class="b${v ? "" : " zero"}" data-tip="${day(d)} · ${num(v)} Besucher · ${num(by[d]?.views || 0)} Aufrufe"><i style="height:${v ? Math.max(2, v / max * 100) : 1}%"></i></div>`; }).join("")}</div>
      <div class="axis"><span>${day(days[0])}</span><span>${day(days.at(-1))}</span></div>`);
  const base = r.funnel.find(x => x.k === "pageview")?.n || 0;
  const funnel = card("Was Besucher machen", r.visitors ? `<div class="bars funnel">${r.funnel.filter(x => x.n || ["pageview", "photo", "scan", "tattoo"].includes(x.k)).map(x => {
      const p = base ? x.n / base : 0; return `<div class="r" style="--w:${Math.max(p * 100, x.n ? 1 : 0)}%"><span>${STEPS[x.k] || x.k}</span><b>${num(x.n)}<small>${base ? Math.round(p * 100) + " %" : ""}</small></b></div>`; }).join("")}</div>` : `<div class="empty">Noch keine Daten</div>`);
  const list = (title, rows, f = x => x) => { const m = Math.max(1, ...rows.map(x => x.n));
    return card(title, rows.length ? `<div class="bars">${rows.map(x => `<div class="r" style="--w:${x.n / m * 100}%"><span title="${esc(f(x.k))}">${esc(f(x.k))}</span><b>${num(x.n)}</b></div>`).join("")}</div>` : `<div class="empty">Noch keine Daten</div>`); };
  const t = r.top;
  return `<div style="display:grid;gap:16px">
    <div class="kpis">${stat("Besucher", r.visitors)}${stat("Seitenaufrufe", r.views)}${stat("Aufrufe pro Besucher", r.visitors ? (r.views / r.visitors).toLocaleString("de-DE", { maximumFractionDigits: 1 }) : "–")}${stat("Gerade online", r.live, r.live ? "active" : "")}</div>
    ${r.days === 1 ? funnel : `<div class="grid2 wide-l stretch">${chart}${funnel}</div>`}
    <div class="grid3 stretch">${list("Herkunft", t.ref.map(x => ({ ...x, k: x.k })))}${list("Länder", t.country, nice.country)}${list("Geräte", t.device)}
      ${r.path ? "" : list("Seiten", t.path, pageName)}${list("Browser", t.browser)}${list("Systeme", t.os)}${t.src.length ? list("Kampagnen (utm_source)", t.src) : ""}${list("Sprachen", t.lang, nice.lang)}</div>
    <p class="hint">Gezählt ohne Cookies: ein Besucher pro Tag und Gerät. Wer „Do Not Track“ eingeschaltet hat, wird nicht gezählt.</p></div>`;
}
let tipEl = null;
function bindTips(root) {
  root.querySelectorAll("[data-tip]").forEach(el => {
    el.onmouseenter = () => { tipEl ||= Object.assign(document.createElement("div"), { className: "tip" }); tipEl.textContent = el.dataset.tip; document.body.append(tipEl);
      const b = el.getBoundingClientRect(); tipEl.style.left = b.left + b.width / 2 + "px"; tipEl.style.top = Math.max(b.top, b.bottom - b.height) + "px";
      const bar = el.querySelector("i"); if (bar) tipEl.style.top = bar.getBoundingClientRect().top + "px"; };
    el.onmouseleave = () => tipEl?.remove();
  });
}

// ---------- Nutzer-Detailseite ----------
async function userPage(id) {
  main.innerHTML = `<button class="back" id="back"><svg class="ic"><use href="#i-arrow--left"/></svg>Nutzer</button><div class="card"><div class="empty">Lädt …</div></div>`;
  $("#back").onclick = () => go("users");
  let u; try { u = await api(`/api/users/${id}`); } catch (e) { main.lastElementChild.innerHTML = err(e); return; }
  const p = u.profile || {}, unl = p.plan === "unlimited" && (!p.plan_until || new Date(p.plan_until) > new Date());
  const SRC = { free: "gratis", token: "mit Credit", unlimited: "Unlimited" };
  const evs = [
    { t: u.created, c: "", x: "Konto angelegt (E-Mail eingegeben)" },
    u.confirmed && { t: u.confirmed, c: "g", x: "E-Mail bestätigt" },
    u.lastSignIn && { t: u.lastSignIn, c: "g", x: "Letzte Anmeldung" },
    p.waitlist_at && { t: p.waitlist_at, c: "", x: "Auf die Warteliste eingetragen" },
    ...u.uses.map(m => ({ t: m.created_at, c: "c", x: `Motiv gestochen (${SRC[m.source] || m.source})` })),
    ...u.stencils.map(s => ({ t: s.created_at, c: "", x: `Stencil gesichert: ${esc(s.name)}` })),
    ...u.audit.map(a => ({ t: a.created_at, c: "", x: `Admin: ${esc(ACTIONS[a.action] || a.action)} · ${auditText(a)}` })),
  ].filter(Boolean).sort((a, b) => new Date(b.t) - new Date(a.t));
  const evHTML = list => list.map(e => `<div class="ev"><i class="${e.c}"></i><span>${e.x}</span><time title="${date(e.t)}">${day(e.t)}</time></div>`).join("");
  main.innerHTML = `<button class="back" id="back"><svg class="ic"><use href="#i-arrow--left"/></svg>Nutzer</button>
    <div class="uhead">${avatar({ ...u, name: p.name }, true)}<div><h1>${esc(u.email)}</h1><p>${statusTag(u.status)}${p.name ? `<span>${esc(p.name)}</span>` : ""}<span class="muted">zuletzt aktiv ${rel(u.lastActive)}</span></p></div></div>
    <div class="kpis">${stat("Credits", p.tokens ?? 0)}${stat("Tarif", unl ? "Unlimited" : "Free")}${stat("Motive gesamt", u.uses.length)}${stat("Stencils", u.stencils.length)}</div>
    <div class="grid2 wide-l">
      <div style="display:grid;gap:16px">
        <details class="card" open><summary><h2>Verlauf</h2><svg class="ic"><use href="#i-chevron--down"/></svg></summary><div class="in"><div class="timeline" id="tl">${evHTML(evs.slice(0, 15))}</div>
          ${evs.length > 15 ? `<button class="btn secondary" id="tlMore">Alle ${evs.length} Einträge zeigen</button>` : ""}</div></details>
        <details class="card"><summary><h2>Stencils <span class="muted">${u.stencils.length}</span></h2><svg class="ic"><use href="#i-chevron--down"/></svg></summary><div class="in">
          ${u.stencils.length ? `<div class="tbl"><table><thead><tr><th>Name</th><th>Gesichert</th><th>Geändert</th></tr></thead><tbody>${u.stencils.map(s => `<tr><td>${esc(s.name)}</td><td class="muted">${day(s.created_at)}</td><td class="muted">${day(s.updated_at)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">Keine gesicherten Stencils</div>`}</div></details>
        <details class="card"><summary><h2>Konto</h2><svg class="ic"><use href="#i-chevron--down"/></svg></summary><div class="in">
          <dl class="info"><div><dt>Status</dt><dd>${statusTag(u.status)}</dd></div><div><dt>Angelegt</dt><dd>${date(u.created)}</dd></div><div><dt>E-Mail bestätigt</dt><dd>${u.confirmed ? date(u.confirmed) : "nein"}</dd></div>
          <div><dt>Letzte Anmeldung</dt><dd>${date(u.lastSignIn)}</dd></div><div><dt>Zuletzt aktiv</dt><dd>${date(u.lastActive)}</dd></div><div><dt>Anmeldung über</dt><dd>${esc((u.providers.length ? u.providers : [u.provider || "email"]).map(x => x === "email" ? "E-Mail-Code" : x === "google" ? "Google" : x).join(", "))}</dd></div>
          <div><dt>Warteliste</dt><dd>${p.waitlist_at ? "seit " + day(p.waitlist_at) : "nein"}</dd></div><div><dt>ID</dt><dd class="muted">${esc(u.id)}</dd></div></dl></div></details>
      </div>
      <div style="display:grid;gap:16px">
        <div class="card"><div class="card-h"><h2>Credits vergeben</h2></div>
          <div class="row"><div class="stepper"><button data-d="-1" aria-label="Weniger">−</button><input id="cAmt" type="number" value="5" min="1" max="10000"><button data-d="1" aria-label="Mehr">+</button></div>
            <div class="seg" id="cDir"><button aria-pressed="true" data-v="1">Gutschreiben</button><button aria-pressed="false" data-v="-1">Abziehen</button></div></div>
          <div class="field"><label>Grund (steht im Protokoll)</label><input class="input" id="cWhy" placeholder="z. B. Kulanz nach Support-Anfrage"></div>
          <button class="btn primary" id="cGo">Credits buchen</button></div>
        <div class="card"><div class="card-h"><h2>Tarif</h2></div>
          <div class="seg" id="uMode" style="justify-self:start"><button data-v="free" aria-pressed="${!unl}">Free</button><button data-v="unlimited" aria-pressed="${unl}">Unlimited</button></div>
          <div class="field" id="uUntilF"><label>Bis (leer = unbegrenzt)</label><input class="input" id="uUntil" type="date" value="${p.plan_until ? p.plan_until.slice(0, 10) : ""}"></div>
          <div class="field"><label>Grund (steht im Protokoll)</label><input class="input" id="uWhy" placeholder="z. B. Artist-Partner, Testphase"></div>
          <button class="btn primary" id="uGo">Tarif speichern</button></div>
      </div></div>`;
  $("#back").onclick = () => go("users");
  $("#tlMore") && ($("#tlMore").onclick = e => { $("#tl").innerHTML = evHTML(evs); e.target.remove(); });
  main.querySelectorAll(".stepper button").forEach(b => b.onclick = () => { const i = $("#cAmt"); i.value = Math.max(1, (+i.value || 0) + +b.dataset.d); });
  const seg = (sel, cb) => main.querySelectorAll(sel + " button").forEach(b => b.onclick = () => { main.querySelectorAll(sel + " button").forEach(x => x.setAttribute("aria-pressed", x === b)); cb?.(b.dataset.v); });
  seg("#cDir"); seg("#uMode", v => { $("#uUntilF").hidden = v !== "unlimited"; }); $("#uUntilF").hidden = !unl;
  $("#cGo").onclick = async () => {
    const dir = +main.querySelector("#cDir [aria-pressed=true]").dataset.v, n = Math.trunc(+$("#cAmt").value), reason = $("#cWhy").value.trim();
    if (!(n >= 1)) return toast("Bitte eine Menge angeben", true); if (reason.length < 3) return toast("Bitte einen Grund angeben", true);
    if (!await confirmBox(dir > 0 ? "Credits gutschreiben?" : "Credits abziehen?", `${dir > 0 ? "+" : "−"}${n} Credits für <b>${esc(u.email)}</b>.`, "Buchen", dir < 0)) return;
    try { const r = await api(`/api/users/${id}/credits`, { delta: dir * n, reason }); toast(`Gebucht, jetzt ${r.tokens} Credits`); userPage(id); } catch (e) { toast(e.message, true); }
  };
  $("#uGo").onclick = async () => {
    const plan = main.querySelector("#uMode [aria-pressed=true]").dataset.v, until = plan === "unlimited" ? $("#uUntil").value : "", reason = $("#uWhy").value.trim();
    if (reason.length < 3) return toast("Bitte einen Grund angeben", true);
    if (!await confirmBox("Tarif ändern?", `<b>${esc(u.email)}</b> bekommt ${plan === "unlimited" ? "Unlimited" + (until ? " bis " + day(until) : " ohne Enddatum") : "wieder Free"}.`, "Speichern")) return;
    try { await api(`/api/users/${id}/plan`, { plan, until: until ? until + "T23:59:59Z" : null, reason }); toast("Tarif gespeichert"); userPage(id); } catch (e) { toast(e.message, true); }
  };
}

// Punkt-Spur wie „Top Contributors“: je Monat eine Zeile, ein Feld pro Tag; leuchtet grün, je mehr Anmeldungen desto heller
function dotMonths(daily) {
  const now = new Date(), max = Math.max(1, ...Object.values(daily)), today = now.toISOString().slice(0, 10);
  const head = `<div class="trk head"><span></span><div class="trk-d">${Array.from({ length: 31 }, (_, i) => `<em>${[0, 7, 14, 21, 28].includes(i) ? i + 1 : ""}</em>`).join("")}</div><span></span></div>`;
  return head + [2, 1, 0].map(back => {
    const m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)), days = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0)).getUTCDate();
    let sum = 0; const cells = Array.from({ length: 31 }, (_, i) => {
      if (i >= days) return `<i class="off"></i>`;
      const key = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), i + 1)).toISOString().slice(0, 10), n = daily[key] || 0; sum += n;
      const lvl = n ? Math.min(3, 1 + Math.floor((n / max) * 2.999)) : 0;
      return `<i class="${lvl ? "on l" + lvl : key > today ? "fut" : ""}" data-tip="${day(key)} · ${num(n)} ${n === 1 ? "Anmeldung" : "Anmeldungen"}"></i>`;
    }).join("");
    return `<div class="trk"><span>${m.toLocaleDateString("de-DE", { month: "long", year: "numeric", timeZone: "UTC" })}</span><div class="trk-d">${cells}</div><b>${num(sum)} ${sum === 1 ? "Anmeldung" : "Anmeldungen"}</b></div>`;
  }).join("");
}
const auditList = list => list?.length ? `<dl class="info">${list.map(a => `<div><dt>${esc(ACTIONS[a.action] || a.action)}<br><span class="hint">${date(a.created_at)}</span></dt><dd class="muted" style="max-width:60%">${auditText(a)}</dd></div>`).join("")}</dl>` : `<div class="empty">Noch keine Einträge</div>`;
const planTag = u => u.plan === "unlimited" && (!u.plan_until || new Date(u.plan_until) > new Date()) ? `<span class="tag dark">Unlimited${u.plan_until ? " bis " + day(u.plan_until) : ""}</span>` : `<span class="tag">Free</span>`;
function auditText(a) {
  const d = a.details || {};
  if (a.action === "credits.purchase" || a.action === "credits.refund") return `${d.delta > 0 ? "+" : ""}${d.delta} Credits${d.amount != null ? " · " + eur(d.amount, d.currency || "eur") : ""} (jetzt ${d.tokens_after})`;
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

// ---------- Start ----------
function go(route) {
  const [view, arg] = route.split("/"), v = VIEWS[view] ? view : "home";
  document.querySelectorAll("nav [data-view]").forEach(b => b.dataset.view === (v === "user" ? "users" : v) ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  if (location.hash.slice(1) !== route) history.pushState(null, "", "#" + route);
  document.body.classList.remove("menu"); tipEl?.remove(); scrollTo(0, 0); VIEWS[v](arg);
}
document.querySelectorAll("nav [data-view]").forEach(b => b.onclick = () => go(b.dataset.view));
addEventListener("popstate", () => go(location.hash.slice(1) || "home"));
$("#menuBtn").onclick = () => document.body.classList.add("menu"); $("#scrim").onclick = () => document.body.classList.remove("menu");
// Hell/Dunkel (gespeichert in diesem Browser)
const themeBtns = () => document.querySelectorAll("[data-theme-set]").forEach(b => b.setAttribute("aria-pressed", b.dataset.themeSet === document.documentElement.dataset.theme));
document.querySelectorAll("[data-theme-set]").forEach(b => b.onclick = () => { document.documentElement.dataset.theme = b.dataset.themeSet; try { localStorage.setItem("stencit-admin-theme", b.dataset.themeSet); } catch {} themeBtns(); });
themeBtns();
addEventListener("error", e => { if (e.target?.matches?.(".av img")) e.target.remove(); }, true); // kein Profilbild: Anfangsbuchstabe bleibt
(async () => {
  try { ME = await api("/api/me"); $("#me").textContent = ME.email;
    $("#conn").innerHTML = `<span class="tag ${ME.supabase ? "ok" : "warn"}">Datenbank</span><span class="tag ${ME.stripe ? (ME.mode === "live" ? "bad" : "ok") : "warn"}">Stripe${ME.stripe ? (ME.mode === "live" ? " live" : " test") : ""}</span>${ME.stats ? `<span class="tag ok">Statistik</span>` : ""}`; }
  catch { $("#me").textContent = "–"; }
  go(location.hash.slice(1) || "home");
})();
