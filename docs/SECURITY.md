# Securitate — stare reală

Principii: autorizare server-side, izolare pe organizație în DB (RLS), cel mai mic privilegiu, secrete doar în mediu.

## Implementat și testat automat
- **Izolare între organizații:** RLS pe toate tabelele de business, FK compuse, teste cu ID-uri modificate (`tenancy.test.ts`, `features.test.ts`).
- **Aplicația rulează fără superuser:** rolul `relavo_app` nu poate citi tabele direct, nu poate deveni superuser, iar `service_role` nu poate crea roluri sau modifica schema (`approle.test.ts`). Toate testele de integrare rulează cu acest rol.
- **Autentificare:** parole scrypt, sesiuni cu token hash-uit, expirare, blocare după 5 eșecuri/15 min, 2FA TOTP, resetare care invalidează sesiunile, răspunsuri care nu divulgă existența conturilor.
- **Limitare de cereri** (contor atomic în Postgres, corect cu mai multe instanțe): înregistrare 6/oră/IP, login 30/10 min/IP, resetare parolă 6/oră/IP, răspuns la ofertă 20/oră/IP, căutare 90/min/utilizator, import 10/oră, încărcări 40/10 min.
- **Antete și CSP:** CSP cu nonce per cerere și `strict-dynamic`, `frame-ancestors 'none'`, HSTS (producție), `nosniff`, `Referrer-Policy`, `Permissions-Policy`, fără `X-Powered-By`. Verificat în browser: zero încălcări pe paginile principale (`security.spec.ts`).
- **Webhook Stripe:** semnătură verificată pe corpul brut, idempotent, ordine inversă tratată.
- **Linkuri publice:** token aleator hash-uit, expirare, revocare automată la versiune nouă.
- **Fișiere:** descărcare doar după RLS, `attachment` + `nosniff`, căi validate (fără traversare), tipuri permise, 10 MB.
- **Export CSV:** formulele sunt neutralizate; exporturile se înregistrează în audit.
- **Loguri:** parole, tokenuri, chei, cookie-uri și emailuri sunt mascate.
- **Configurare:** în producție aplicația refuză să pornească cu http, DB de dezvoltare, rol privilegiat sau Stripe fără secret de webhook.
- **Backup:** criptat, cu sumă de control și test de restaurare (RUNBOOK.md).
- **Audit:** append-only (nu se poate modifica nici de service_role).

## Lacune cunoscute (nu le prezentăm ca rezolvate)
- Limitarea de cereri acoperă acțiunile sensibile enumerate, nu toate rutele; nu există WAF/DDoS.
- Nu există verificare a parolelor compromise, notificări de login nou sau gestionare avansată a dispozitivelor.
- CSRF: Server Actions verifică originea (mecanism Next) și cookie-ul este `SameSite=Lax`; nu există token CSRF propriu pentru rutele API.
- Stocarea fișierelor este pe disc local (adaptor), fără scanare antivirus.
- Exportul, ștergerea și retenția datelor unei organizații nu sunt automatizate. **Produsul nu este „conform GDPR”**: politici, DPA și temeiuri legale cer validare juridică.
- Autentificarea în producție: vezi decizia A/B din DEPLOYMENT.md.
- Nicio testare de penetrare externă; recomandată înainte de clienți plătitori.
