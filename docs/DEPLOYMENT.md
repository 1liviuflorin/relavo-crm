# Deployment (relavo.ro · app.relavo.ro)

> Stare: tot ce poate fi testat fără conturi externe este testat (rol DB fără superuser, CSP, rate limiting, email SMTP, backup/restaurare). **Netestate**: imaginea Docker (nu exista Docker în mediul de dezvoltare), hostingul ales, un furnizor SMTP real, Supabase/Stripe live.

## 0. Decizie deschisă: autentificarea în producție
Aplicația are autentificare proprie (parole scrypt, sesiuni, TOTP, resetare, blocare la eșecuri) în schema `auth` locală, testată. Pe **Supabase** schema `auth` este deținută de Supabase Auth, deci avem două variante:
- **A (recomandat, mai rapid, deja testat):** redenumim schema noastră în `app_auth`, folosim orice Postgres administrat (inclusiv baza Supabase) și păstrăm autentificarea proprie. Modificare mecanică în migrații + teste, fără logică nouă.
- **B:** Supabase Auth (GoTrue). Cere un adaptor nou, verificat pe un proiect real, și migrarea utilizatorilor/TOTP/sesiunilor. Aduce login social și șabloane de email gata făcute.

## 1. Baza de date
1. Postgres 15+ în regiune UE (Supabase UE sau alt furnizor).
2. Aplică migrațiile din `supabase/migrations/` în ordine (0001…0008). **Nu** aplica `supabase/local/` (doar dezvoltare).
3. Creează rolul aplicației (nu superuser, nu ocolește RLS):
   `psql "$ADMIN_URL" -v app_password="'<parolă-lungă>'" -f supabase/prod/app_role.sql`
4. `DATABASE_URL=postgres://relavo_app:***@host:5432/relavo`. Aplicația refuză să pornească în producție cu un rol privilegiat (vezi `src/server/env.ts`).
5. Conexiuni prin pooler: funcționează cu PgBouncer în mod transaction (toate operațiile folosesc `begin … set local role … commit`).
6. Activează backup-urile automate ale furnizorului **și** rulează `scripts/backup.sh` (vezi RUNBOOK.md).

## 2. Variabile de mediu
| Variabilă | Obligatoriu | Note |
|---|---|---|
| `DATABASE_URL` | da | rolul `relavo_app` |
| `NEXT_PUBLIC_APP_URL` | da | `https://app.relavo.ro` (se inline-ază la build) |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | pentru plăți | întâi test mode; vezi STRIPE.md |
| `SMTP_URL`, `EMAIL_FROM` | recomandat | `smtps://user:parolă@host:465`; fără ele emailurile rămân în coadă |
| `CRON_SECRET` | pentru retry email | ≥ 24 caractere aleatoare |
| `STORAGE_DIR` | dacă folosești disc | disc persistent; **nu** pe sistem de fișiere efemer. Pe Supabase Storage vezi LIMITATIONS |

Valorile nu intră în repository. `SKIP_ENV_CHECK=1` dezactivează validarea (doar local/teste; loghează avertisment).

## 3. Rulare
- **Container:** `docker build --build-arg NEXT_PUBLIC_APP_URL=https://app.relavo.ro --build-arg NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_... -t relavo .` apoi rulează cu variabilele de mediu. Verificare: `GET /api/health` → 200.
- **Fără container:** `npm ci && npm run build && npm start` (Node ≥ 20.9).
- Aplicația trebuie să stea în spatele unui proxy HTTPS care setează `x-forwarded-for` (limitarea de cereri folosește primul IP din antet; nu expune aplicația direct pe internet fără proxy de încredere).

## 4. DNS și email
- `relavo.ro` → site de prezentare; `app.relavo.ro` → aplicația.
- Pentru `contact@relavo.ro` / expeditor: **SPF**, **DKIM** (furnizorul SMTP îți dă recordurile) și **DMARC** (`v=DMARC1; p=quarantine; rua=mailto:contact@relavo.ro`), altfel verificările de cont ajung în spam.
- Retry email: apelează la 5 minute `POST https://app.relavo.ro/api/jobs/email` cu `Authorization: Bearer $CRON_SECRET` (orice cron: Vercel Cron pe plan care permite, GitHub Actions, cron-job.org, pg_cron+pg_net).

## 5. Stripe live
Vezi `docs/STRIPE.md`. Webhook: `https://app.relavo.ro/api/stripe/webhook`, un `whsec_` separat pentru live. `npm run stripe:setup -- --live` creează prețurile live.

## 6. După deployment (listă de verificare)
1. `/api/health` → 200. 2. Înregistrare + email de confirmare primit (nu în spam). 3. Login + 2FA. 4. Creează organizație, import CSV. 5. Plată de test (test mode), webhook primit (`select * from billing_events order by processed_at desc`). 6. Acordă admin platformă: `DATABASE_URL=<admin> npm run admin:grant -- liviu@relavo.ro`. 7. Rulează un backup + restore drill. 8. Verifică antetele pe https://securityheaders.com.

## 7. Rollback
Migrațiile sunt aditive. Pentru rollback de cod: redeploy imaginea anterioară (schema rămâne compatibilă dacă nu ai rulat o migrație nouă). Pentru date: restaurare din backup (RUNBOOK.md), niciodată ștergeri manuale în producție.
