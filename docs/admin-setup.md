# Admin Center einrichten (admin.stencit.com)

Das Admin Center liegt im Ordner `admin/` und läuft als eigener Cloudflare Worker `stencit-admin`.
Die App (`tryonflash`) ist davon getrennt: Ein Push auf `main` ändert an der App nur, was in `public/` und `src/` liegt.

## So ist es abgesichert

1. **Cloudflare Access** steht vor der Adresse. Ohne Anmeldung mit einer freigegebenen E-Mail kommt niemand auch nur bis zur Seite.
2. **Der Worker prüft selbst noch einmal** das Access-Token (Signatur, Ablauf, Zielgruppe) und ob die E-Mail in `ADMIN_EMAILS` steht.
   Fehlt die Access-Einstellung, ist alles gesperrt (nicht offen).
3. **Ändernde Aktionen** (Credits, Tarif, Stripe) gehen nur von der Admin-Seite selbst aus (Herkunft + eigener Header) und brauchen eine Bestätigung.
4. **Geheime Schlüssel** (Supabase, Stripe) liegen nur als Secret im Worker. Sie stehen nicht im Code und nicht im Browser.
5. **Protokoll:** Jede Änderung wird mit Admin-E-Mail, Zeit und Grund gespeichert. Niemand kann Einträge ändern oder löschen.
6. Keine Suchmaschine (noindex), keine Einbettung in fremde Seiten, strenge Inhaltsregeln (nur eigene Skripte).

Wichtig: Schlüssel nie in den Chat kopieren, nur direkt in Cloudflare eintragen.

## Schritt 1: Datenbank

Supabase → SQL Editor → New query → Inhalt von `supabase/admin.sql` einfügen → Run.
Ergebnis: Tabelle `admin_audit` und die Funktionen `admin_add_tokens`, `admin_set_plan`, `admin_log` (nur für den Server).

Danach genauso `supabase/admin-docs.sql` ausführen: privater Speicher `admin-docs` (nur PDF/Bilder, max. 25 MB) und Tabelle `admin_docs`
für den Bereich **Dokumente**. Auch hier kommt nur der Server dran, die App nicht.

## Schritt 2: Cloudflare Access (Zero Trust, kostenlos bis 50 Personen)

1. Cloudflare-Dashboard → **Zero Trust**. Beim ersten Mal einen Team-Namen wählen, z. B. `stencit`
   (ergibt `stencit.cloudflareaccess.com`) und den kostenlosen Plan.
2. **Settings → Authentication → Login methods:** „One-time PIN“ ist schon da (Code per E-Mail).
   Optional zusätzlich **Google** hinzufügen; dann gilt die 2-Faktor-Anmeldung deines Google-Kontos.
3. **Access → Applications → Add an application → Self-hosted:**
   - Name: `Stencit Admin`
   - Domain: `admin.stencit.com`
   - Session Duration: `24 hours`
   - Policy: Name `Admins`, Action **Allow**, Include → **Emails** → deine Admin-Adresse(n)
4. Nach dem Speichern in der Application unter **Overview** den **Application Audience (AUD) Tag** kopieren.
5. Mir Team-Namen und AUD-Tag schicken (beides ist nicht geheim). Ich trage sie in `admin/wrangler.jsonc` ein (`ACCESS_TEAM`, `ACCESS_AUD`)
   und auch die Admin-E-Mails (`ADMIN_EMAILS`).

## Schritt 3: Worker anlegen

1. Cloudflare → **Workers & Pages → Create → Import a repository** → `jopassenberg/TryOnFlash`.
2. Projektname `stencit-admin`, **Root directory: `admin`**, Deploy command `npx wrangler deploy`.
3. Nach dem ersten Deploy: Worker → **Settings → Domains & Routes → Add → Custom domain** → `admin.stencit.com`.

## Schritt 4: Geheime Schlüssel eintragen

Worker `stencit-admin` → **Settings → Variables and Secrets → Add** (Typ **Secret**):

| Name | Woher |
|---|---|
| `SUPABASE_SERVICE_KEY` | Supabase → Project Settings → API Keys → **secret** Key (früher „service_role“) |
| `STRIPE_SECRET_KEY` | Stripe → Developers → API keys → **Create restricted key** (siehe unten) |

**Stripe-Schlüssel (eingeschränkt, nur was nötig ist):** zuerst im **Testmodus** anlegen (`rk_test_…`).
Rechte: *Products* → Write, *Prices* → Write, *Checkout Sessions* → Read. Alles andere: None.
Später für echte Zahlungen denselben Schlüssel im Live-Modus anlegen und austauschen; das Admin Center zeigt dann „Stripe live“.

## Schritt 5: Prüfen

`https://admin.stencit.com` öffnen → Cloudflare fragt nach der E-Mail → Code eingeben → Übersicht erscheint.
Unten links stehen „Datenbank“ und „Stripe“ grün, wenn beide Schlüssel stimmen.

## Dokumente

Im Bereich **Dokumente** liegen Gewerbe, Finanzamt, Bank, Zahlungen, Belege, Verträge, Rechtliches und App-Unterlagen.
Hochladen per Knopf oder Datei hineinziehen. Kategorie und Datum werden aus dem Dateinamen erkannt
(z. B. `2026-11-24 Finanzamt Steuernummer.pdf`), lassen sich vor dem Hochladen aber ändern.
Filtern nach Kategorie und Jahr, Suche in Titel, Notiz und Stichwörtern. Löschen heißt Papierkorb: ausgeblendet, jederzeit wiederherstellbar.
Dateien gibt es nur über den Admin-Server (keine öffentlichen Links). Jede Aktion steht im Protokoll.

**Fotos von Papierdokumenten** macht das Scan-Werkzeug zu sauberen PDF-Kopien (gerade gerückt, Knicke und Schatten weg, weißes Papier):

```
swift tools/scan/scan.swift --out "2026-11-24 Finanzamt Steuernummer.pdf" foto1.jpg foto2.jpg
```

`--gray` für Schwarz-Weiß wie ein Kopierer, `--card` für Ausweise/Karten in Originalgröße auf einer A4-Seite.
