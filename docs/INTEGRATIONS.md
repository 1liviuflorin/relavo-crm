# Integrări

| Integrare | Etapă | Sursă de adevăr | Stare |
|---|---|---|---|
| Supabase (auth/DB/storage) | P0 | Supabase | de configurat |
| Stripe (abonamente Relavo) | P0 | Stripe (starea vine **doar** din webhook sau din citire server-la-server) | implementat; netestat cu Stripe real (vezi STRIPE.md) |
| Email Gmail/M365 (OAuth) | P2 | furnizorul de email (mesaje), CRM (asocieri) | planificat |
| SmartBill / Oblio | P2 | furnizorul (document fiscal), CRM (copie + status) | API de verificat; MVP = manual |
| AI (adaptor) | P2 | CRM (propuneri); calcule deterministe | planificat |
| WhatsApp/SMS/telefonie | P3+ | — | planificat |
| Semnătură electronică | P3+ | — | planificat |

Pentru fiecare integrare se documentează: permisiuni cerute, test de conexiune, stare, ultima sincronizare, eroare explicată, reconectare, deconectare, retry. Nicio integrare nu e declarată funcțională până nu are flux real testat.
