# Arhitectură

Monolit modular. Fără microservicii până la un motiv măsurabil.

## Stack (versiuni verificate în registry la 16.11.2026; recitim documentația oficială înainte de fiecare integrare)
| Zonă | Alegere | Note |
|---|---|---|
| Framework | Next.js 16.4 (App Router), React 19, TypeScript strict | Node ≥ 20.9; mediul are Node 22 |
| UI | Tailwind CSS 4, primitive accesibile (Radix/React Aria — de ales la pasul 3) | WCAG 2.2 AA, `prefers-reduced-motion` |
| Date | PostgreSQL prin Supabase (regiune UE) | Auth, DB, Storage |
| Validare | Zod 4 | aceeași schemă pe client și server |
| Plăți abonament | Stripe (Checkout/Elements, webhooks verificate) | idempotență prin tabel `billing_events` |
| Joburi | P0–P1: coadă în Postgres (`FOR UPDATE SKIP LOCKED`) + cron; P2: reevaluare (ex. Inngest) | retry cu backoff, idempotency keys |
| Teste | Vitest (unit), integrare cu Postgres real (RLS), Playwright (e2e, inclusiv viewport iPhone/WebKit) | |

## Straturi
```
src/
  app/            # rute, layout-uri, Server Actions subțiri (fără reguli de business)
  ui/             # design system, componente
  services/       # reguli de business pure/reutilizabile (quotes, pipeline, promises, billing…)
  data/           # acces la date (queries tipizate), un singur loc pentru SQL/ORM
  authz/          # permisiuni, roluri, vizibilitate (own/team/org)
  integrations/   # adaptoare: stripe, email, invoicing, ai, messaging, esign
  jobs/           # handlere idempotente
  events/         # evenimente de domeniu (outbox)
  observability/  # loguri cu redactare, metrici, corelare
  api/ (route handlers) # API autentificat /api/v1/* pentru viitoarele aplicații
supabase/migrations/   # schema + politici RLS
```
Regula: UI → services → data. Serviciile primesc un `Context { userId, orgId, role, db }`; nu citesc cookie-uri.

## Multi-tenancy (decizie centrală)
1. Fiecare tabel de business are `organization_id NOT NULL`.
2. RLS activ pe toate tabelele; politicile folosesc funcții `SECURITY DEFINER` stabile (`is_org_member(org)`, `has_permission(org, module, action)`), nu subinterogări duplicate.
3. Cererile utilizatorului rulează cu clientul **user-scoped** (JWT), niciodată cu service role.
4. Service role doar în webhooks și joburi; fiecare apel primește `orgId` explicit și îl verifică pe fiecare interogare. Cheia nu ajunge în client sau repository.
5. Cheile străine sunt compuse `(organization_id, id)` acolo unde e posibil, ca o înregistrare din org A să nu poată referi una din org B.
6. Storage: bucket privat, cale `org_id/…`, politici pe prefix; descărcare prin URL semnat de scurtă durată.
7. Ascunderea butoanelor nu e autorizare: fiecare Server Action/API verifică permisiunea.

## Bani și timp
- Sume: `bigint` în unități minore + `currency char(3)`; cote de taxă în puncte-bază; cantități `numeric(12,3)`. Fără float. Calcule în `services/money` cu teste.
- Momente: `timestamptz` (UTC); fus orar la organizație; date calendaristice (`date`) separate de timestamps.
- Concurență: coloană `version int` + `UPDATE … WHERE version = $n` pe oferte, oportunități, proiecte.

## Platform admin
Tabel `platform_admins(user_id)` populat printr-o migrare/seed controlat pentru user ID-ul verificat al lui Liviu (liviu@relavo.ro după verificarea emailului). Verificat server-side, fiecare acțiune în `audit_logs`. Fără impersonare; acces de suport doar cu justificare, limitat în timp, auditat (P2).

## Domenii
- relavo.ro: site de prezentare (proiect/deploy separat sau rută `(marketing)`; decis la pasul 3).
- app.relavo.ro: aplicația. Cookie-uri de sesiune pe `app.relavo.ro`, nu pe `.relavo.ro`.
- Portalul clientului (P2): origine separată (ex. `portal.relavo.ro`) pentru izolarea sesiunilor.

## Decizii deschise (necesită Liviu)
Vezi secțiunea „Blocaje" din IMPLEMENTATION_PLAN.md.
