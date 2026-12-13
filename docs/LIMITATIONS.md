# Limitări curente (după runda 3)

## Nu este implementat (nu apare ca funcțional în UI, sau e marcat „Planificat")
- **Stripe / plată abonament**: implementat (plată în site, webhook, schimbare plan, anulare, actualizare card), testat cu client simulat și semnături reale de webhook. **Netestat cu Stripe real**: vezi `docs/STRIPE.md`. Nu există Stripe Tax, facturi fiscale RO din abonament sau portal Stripe.
- **Producție**: autentificarea proprie rulează în schema `auth` locală; pe Supabase trebuie fie redenumită (varianta A), fie înlocuită cu Supabase Auth (varianta B), vezi `docs/DEPLOYMENT.md`. Supabase Storage nu e conectat. Imaginea Docker și hostingul nu au fost testate.
- **Email**: adaptor SMTP cu coadă și retry, testat pe un server SMTP local; **netestat cu un furnizor real** și fără configurarea DNS (SPF/DKIM/DMARC).
- **XLSX, previzualizare import, potrivire manuală a coloanelor, import în fundal.** Fișierele se stochează pe disc local (adaptor), nu în Supabase Storage; PDF-ul ofertei se obține prin „Tipărește / PDF” din browser, nu generat pe server.
- Vizualizările salvate, coloanele configurabile și acțiunile în masă există doar pentru **clienți** (nu și pentru oportunități, oferte etc.). Fuziunea duplicatelor există doar pentru companii. Formular public de lead, remindere/recurență sarcini și formularele care să păstreze datele la eroare lipsesc. Notificările sunt calculate din date (fără email/push).
- Drag & drop în Kanban nu funcționează pe touch: pe telefon se folosește selectorul de etapă din card.
- Graficele sunt în moneda organizației; sumele în alte monede apar separat, nu se convertesc.
- Datele demo sunt fictive; o organizație demo pe utilizator.
- **Roluri/portal client**, echipe (vizibilitate „echipă" = „propriu"), automatizări (doar regulile predefinite: sarcină la etapă, proiect la câștig), AI, suport, marketing, rapoarte avansate, i18n engleză (UI doar în română).
- **Cozi de joburi** și observabilitate (loguri cu redactare, alerte), backup/restaurare documentate dar netestate pe infrastructură reală, rate limiting în afară de blocarea la login.
- **Facturare clienți**: doar urmărire manuală, etichetată; nu se emit facturi fiscale.

## Atenție
- Acceptarea online a ofertei nu este semnătură electronică calificată.
- Prețurile planurilor sunt ipoteze comerciale; durata trial-ului (14 zile) este o presupunere de lucru — de confirmat.
- Nu există validare juridică (GDPR, termeni, politici). Produsul nu este declarat „conform GDPR".
- Testele mobile rulează în Chromium cu viewport iPhone, nu în Safari real.
- Calea de acces în producție necesită un rol Postgres care nu e superuser și poate face `SET ROLE authenticated` (altfel RLS este ocolit).
