// Hell/Dunkel vor dem ersten Zeichnen setzen (kein Aufblitzen). Gespeicherte Wahl, sonst wie das System.
(() => { let t = null; try { t = localStorage.getItem("stencit-admin-theme"); } catch {}
  document.documentElement.dataset.theme = t === "light" || t === "dark" ? t : matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"; })();
