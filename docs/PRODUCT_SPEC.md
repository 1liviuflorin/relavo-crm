# Relavo — sinteza specificației

Specificația completă (32 secțiuni) este documentul-sursă furnizat de Liviu; acest fișier fixează ce se aplică în etapa curentă.

## Promisiune
Cinci întrebări zilnice: cui răspund, ce am promis, ce vânzări sunt blocate, ce trebuie livrat, ce trebuie încasat.

## Perimetru etapa 1 (website responsive)
Doar web (desktop, tabletă, telefon, Safari iOS). Fără aplicații native, fără offline.

## Etape
- **P0** Fundație: auth, organizații, roluri, izolare date, design system, abonamente.
- **P1** MVP: clienți, leaduri, pipeline, sarcini, promisiuni, oferte, proiecte simple, import, dashboard.
- **P2** Email, portal client, facturare integrată, automatizări, AI asistat.
- **P3** Suport, marketing, rapoarte avansate, canale, personalizare.
- **P4** Enterprise, marketplace, aplicații Windows/iOS.

Flux MVP: înregistrare firmă → import clienți → cerere → ofertă → acceptare → proiect → urmărire încasare → raport.
Modulele din P2+ sunt ascunse sau marcate „Planificat" în UI.

## Decizii comerciale de lucru
- Planuri: Start 129 lei/2 utilizatori, Business 329/5, Pro 749/10, Enterprise personalizat. Ipoteze, editabile din administrare; prețurile reale trăiesc în Stripe.
- Limbi: ro (implicit), en. Monedă implicită RON; sume stocate cu monedă explicită.
- Acceptarea online a ofertei nu este semnătură electronică calificată.
- Urmărirea facturilor externe/încasărilor este manuală în MVP și etichetată ca atare.
