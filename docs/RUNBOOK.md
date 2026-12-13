# Runbook operațional

## Backup și restaurare (testat local)
- **Backup:** `DATABASE_ADMIN_URL=… BACKUP_PASSPHRASE=… ./scripts/backup.sh /cale/backups` → fișier `.dump.enc` (pg_dump custom, AES-256) + `.sha256`. Programează zilnic; păstrează ≥ 14 zile; copiază în alt cont/regiune. Parola de criptare se ține în seif, separat de backup.
- **Test de restaurare (lunar și înainte de lansare):** `DATABASE_ADMIN_URL=<sursa> DRILL_ADMIN_URL=<server>/postgres BACKUP_PASSPHRASE=… ./scripts/restore-drill.sh fișier.dump.enc`. Restaurează într-o bază temporară și compară organizații, clienți, oportunități, oferte, acceptări, audit, numărul de politici RLS și de tabele cu RLS. Rezultat așteptat: `✓ date și politici RLS identice`.
- **Restaurare reală:** pe un server nou creează mai întâi rolurile (`authenticated`, `anon`, `service_role`, `relavo_app`), apoi `pg_restore --no-owner --dbname=… fișier.dump`. Verifică cu drill-ul înainte de a muta traficul.
- Un backup netestat nu este un backup.

## Rotirea secretelor
| Secret | Cum |
|---|---|
| Parola `relavo_app` | `alter role relavo_app password '…'`, actualizează `DATABASE_URL`, redeploy |
| `STRIPE_WEBHOOK_SECRET` | Dashboard → endpoint → Roll secret; actualizează variabila imediat (Stripe acceptă ambele secrete o perioadă) |
| `STRIPE_SECRET_KEY` | Roll key în Dashboard; actualizează; redeploy |
| `CRON_SECRET` | schimbă variabila și configurarea cron-ului |
| SMTP | parolă nouă la furnizor → `SMTP_URL` |
Dacă un secret a fost expus: rotește-l întâi, investighează după.

## Monitorizare (de configurat la furnizorul de hosting/uptime)
- Uptime pe `GET /api/health` (503 = baza de date indisponibilă). Alertă după 2 eșecuri consecutive.
- Loguri JSON (câmpurile sensibile sunt mascate de `src/server/log.ts`). Alertă pe `"level":"error"`.
- Webhook Stripe: `select type, processed_at from billing_events order by processed_at desc limit 20;` și, în Dashboard, endpoint-ul nu trebuie să arate eșecuri.
- Email blocat: `select to_email, attempts, last_error from email_outbox where status <> 'sent' order by created_at desc;` (`failed` = epuizat, necesită intervenție).
- Audit: `select * from audit_logs where action like 'platform.%' order by created_at desc;`

## Incident: suspiciune de acces între organizații
1. Dezactivează aplicația (scale 0) sau blochează trafic. 2. Păstrează logurile și o copie a bazei (`backup.sh`). 3. Rulează `npm test` pe versiunea curentă (testele de izolare din `tenancy.test.ts`). 4. Verifică `audit_logs` pentru acțiunile sensibile. 5. Notifică clienții afectați; obligații GDPR de notificare: cere sfatul juristului.

## Operații frecvente
- Admin platformă: `npm run admin:grant -- email` (cere cont existent cu email confirmat).
- Acces suport la datele unei firme: nu există impersonare; accesul se face doar prin intermediul membrului organizației sau prin interogări auditate cu justificare.
- Ștergere/export date ale unei organizații: nu este încă automatizat (vezi LIMITATIONS); se face manual, cu backup prealabil și jurnal.
