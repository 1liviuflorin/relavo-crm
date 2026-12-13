# Plan de implementare

Fiecare pas se încheie cu raport: ce funcționează, ce s-a testat, ce rămâne.

| Pas | Conținut | Ieșire verificabilă |
|---|---|---|
| 0 ✅ | Inspecție mediu, documente | acest director |
| 1 ✅ | Scaffold Next.js/TS/Tailwind, lint, Vitest, CI; migrații pentru identitate + RLS; teste izolare | teste cross-tenant trec pe Postgres real |
| 2 ✅ | Auth (înregistrare, verificare email, login, reset, 2FA), organizații, invitații, roluri, selector organizație | utilizator în 2 organizații comută; invitație expiră |
| 3 ✅ | Design system, temă light/dark, i18n ro/en, layout desktop + navigație mobilă, onboarding reluabil | pagini pe viewport iPhone (Playwright WebKit) |
| 4 ✅ | Clienți/companii/contacte, leaduri → conversie, pipeline (Kanban+tabel), sarcini, promisiuni | conversia păstrează relațiile |
| 5 ✅ | Catalog, oferte versionate, link public, acceptare, change requests | totaluri exacte; acceptare nu se suprascrie |
| 6 ✅ | Proiecte din oportunitate câștigată (o singură dată), checklist pregătire, blocaje | test idempotență |
| 7 ✅ | Facturi/încasări manuale, import CSV/XLSX, dashboard „Astăzi", rapoarte de bază | import cu erori pe rând |
| 8 ✅* | Stripe: planuri, checkout, webhooks idempotente, limite în backend, read-only | webhook dublu nu dublează |
| 9 🟡 | Panou platform admin, audit, hardening, backup/restore, deployment | acceptare MVP |
| P2+ | Email, portal, facturare integrată, automatizări, AI | după validarea MVP |

## Decizii confirmate (Liviu, 16.11.2026)
- Entitatea juridică: **Relavo CRM SRL** (în curs de înființare).
- Dezvoltare: **local pe Postgres**, apoi migrare pe Supabase. Migrațiile SQL rămân portabile; funcțiile de auth sunt izolate într-un strat `auth` compatibil cu `auth.uid()`.
- Trial/expirare: **7 zile de grație după expirare, apoi read-only, fără ștergere de date.**

## Blocaje rămase (pașii ulteriori)
1. **Migrarea pe Supabase:** proiect în regiune UE creat de Liviu; cheile merg doar în `.env`.
2. **Pasul 8:** cont Stripe (test mode fără firmă; plăți reale după înregistrarea Relavo CRM SRL).
3. **Pasul 9:** hosting, DNS relavo.ro / app.relavo.ro, email tranzacțional cu SPF/DKIM.

## Limita mediului curent
Sandbox-ul nu are Postgres/Supabase, deci aici pot scrie și rula teste unitare și pot valida SQL doar dacă instalez Postgres local. Aplicația pornește complet doar pe mașina ta/hosting, cu variabilele din `.env.example`.
