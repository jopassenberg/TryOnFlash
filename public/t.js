// Besucherzählung ohne Cookies für Unterseiten (Datenschutz, Impressum, geteilte Links) – wie in der App, siehe src/stats.js.
// Meldet nur „Seite aufgerufen“, Pfad und Herkunfts-Website; nichts wird auf dem Gerät gespeichert. Nur auf stencit.com.
(() => {
  if (location.hostname !== "stencit.com") return;
  try { const u = new URLSearchParams(location.search).get("utm_source") || "";
    navigator.sendBeacon("/api/t", new Blob([JSON.stringify({ n: "pageview", p: location.pathname, r: document.referrer, u })], { type: "text/plain" })); } catch {}
})();
