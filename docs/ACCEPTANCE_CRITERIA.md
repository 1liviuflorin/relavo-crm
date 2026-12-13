# Criterii de acceptare — stare reală

Legendă: ✅ testat automat · 🟡 parțial · ⏳ etapă viitoare

| # | Criteriu | Stare | Unde este testat |
|---|---|---|---|
| 1 | Firma A nu accesează date/fișiere ale firmei B (ID modificat inclusiv) | ✅ date, FK, prefix fișiere · 🟡 Storage real (Supabase) netestat | tenancy.test.ts |
| 2 | Invitațiile și rolurile respectă permisiunile | ✅ | tenancy.test.ts |
| 3 | Conversia leadului păstrează relațiile | ✅ | flow.test.ts |
| 4 | Oferta calculează corect totalurile și păstrează versiunea acceptată | ✅ (inclusiv paritate TS↔DB pe 300 linii aleatoare) | flow.test.ts, server.test.ts |
| 5 | Modificarea ofertei nu suprascrie acceptarea | ✅ | flow.test.ts |
| 6 | Oportunitatea câștigată generează proiectul o singură dată | ✅ | flow.test.ts |
| 7 | Promisiunile întârziate apar corect | ✅ | flow.test.ts, e2e |
| 8 | Importul raportează erori și duplicate | ✅ CSV · ⏳ XLSX | server.test.ts |
| 9 | Webhookurile duplicate nu dublează abonamentele | ✅ DB + endpoint cu semnătură, duplicate, ordine inversă · 🟡 netestat cu Stripe real | billing.test.ts, stripe.test.ts |
| 10 | Clientul din portal vede doar resursele autorizate | ⏳ portal (P2); doar linkul public de ofertă e implementat | flow.test.ts |
| 11 | Limitele planului se aplică în backend | ✅ utilizatori, companii, read-only | billing.test.ts |
| 12 | AI nu accesează date în afara permisiunilor | ⏳ AI (P2) | — |
| 13 | Joburile se reiau fără efecte duplicate | 🟡 idempotență webhook/proiect/conversie testată; coada de joburi nu e implementată | — |
| 14 | Fluxul principal funcționează pe mobil | 🟡 e2e pe viewport iPhone în Chromium; Safari/WebKit real netestat | tests/e2e |
| 15 | Datele persistă după reîncărcare și reconectare | ✅ | tests/e2e |
