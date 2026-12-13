# Plata abonamentului (Stripe) — plată în site

## Cum funcționează
- Utilizatorul plătește în dialogul din `/billing`, fără redirecționare către o pagină Stripe. Câmpurile de card sunt **Stripe Payment Element** (iframe securizat) stilizate prin Appearance API cu culorile temei Relavo. Numărul cardului nu atinge serverele Relavo (PCI SAQ A). Câmpuri de card construite de noi nu sunt permise fără certificare PCI mult mai grea.
- Server: `stripe.subscriptions.create` cu `payment_behavior: default_incomplete`, `save_default_payment_method: on_subscription`, `expand: latest_invoice.confirmation_secret`. Clientul confirmă cu `stripe.confirmPayment({redirect: 'if_required'})`; 3D Secure se afișează în dialog.
- **Activarea nu depinde de browser**: după confirmare, serverul citește abonamentul direct de la Stripe (și/sau primește webhook-ul semnat) și abia atunci îl marchează activ. Un abonament `incomplete` nu modifică perioada de probă.
- Webhook: `POST /api/stripe/webhook` (semnătură verificată pe corpul brut, idempotent pe `event.id`, evenimentele vechi nu suprascriu pe cele noi, client Stripe verificat față de organizație).
- Operații din aplicație (doar owner): schimbare plan (proporțional, `error_if_incomplete`), anulare/reluare la sfârșit de perioadă, actualizare card prin SetupIntent (reîncearcă automat factura restantă).
- Stări: `past_due` → 7 zile grație; `unpaid`/`paused` → doar-citire; `canceled` → doar-citire. Datele nu se șterg.

## Configurare (test mode)
1. În Stripe Dashboard (test mode) copiază cheile în `.env`: `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`.
2. `npm run stripe:setup` creează produsele și prețurile (lunar + anual, RON) și le leagă de tabelul `plans`. Rulează idempotent.
3. Webhook local: `stripe listen --forward-to localhost:3000/api/stripe/webhook` → pune `whsec_...` în `STRIPE_WEBHOOK_SECRET`.
4. În producție: adaugă endpoint-ul `https://app.relavo.ro/api/stripe/webhook` în Dashboard cu evenimentele `customer.subscription.created|updated|deleted|paused|resumed` și `invoice.paid`, `invoice.payment_failed`.
5. Card de test: 4242 4242 4242 4242 (orice dată viitoare, orice CVC); 4000 0025 0000 3155 cere 3D Secure; 4000 0000 0000 9995 este refuzat.

## Decizii comerciale de confirmat
- Preț anual = 10 × lunar (2 luni gratuite): ipoteză, editabilă în `plans.price_yearly_minor` (apoi rulezi din nou `stripe:setup`).
- Prețurile includ sau exclud TVA? Acum sunt tratate ca sume fără calcul de taxe; Stripe Tax nu este activat.
- Trial: 14 zile în aplicație (fără card) + 7 zile grație; nu există trial în Stripe.

## Netestat
Nu am putut contacta Stripe din mediul de dezvoltare. Logica este testată cu un client simulat și cu semnături webhook reale generate de biblioteca Stripe; **plata cu card real (test mode) trebuie încercată de tine** înainte de lansare, inclusiv 3D Secure, plată eșuată și actualizarea cardului.
