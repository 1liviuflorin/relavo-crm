'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { loadStripe, type Appearance, type Stripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { formatMoney } from '@/lib/money';
import { cancelSubscriptionAction, changePlanAction, finishCardUpdateAction, startCardUpdateAction, startCheckoutAction, syncPaymentAction } from './actions';

interface Plan { code: string; name: string; monthly: string | null; yearly: string | null; currency: string; users: number; ready: boolean }
interface State { status: string; plan: string; interval: 'month' | 'year' | null; mode: string; periodEnd: string | null; cancelAtPeriodEnd: boolean; hasStripeSubscription: boolean; pending: boolean }
interface Inv { id: string; number: string | null; amount: number; currency: string; status: string | null; created: number; url: string | null; pdf: string | null }
type Interval = 'month' | 'year';
type Step = 'loading' | 'pay' | 'confirming' | 'done' | 'timeout' | 'error';
const FEATURES = ['Clienți, cereri și pipeline', 'Oferte cu link securizat și acceptare online', 'Proiecte, promisiuni și încasări', 'Dashboard „Astăzi" și rapoarte'];
const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fmtDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('ro-RO', { dateStyle: 'long', timeZone: 'Europe/Bucharest' }) : '—');

/** Preț care „numără" până la valoare; respectă prefers-reduced-motion. */
function Count({ value, currency }: { value: bigint; currency: string }) {
  const [shown, setShown] = useState(value); const from = useRef(value);
  useEffect(() => {
    if (reduced()) { setShown(value); from.current = value; return; }
    const start = performance.now(), a = Number(from.current), b = Number(value); let raf = 0;
    const tick = (t: number) => { const p = Math.min(1, (t - start) / 450), e = 1 - Math.pow(1 - p, 3); setShown(BigInt(Math.round(a + (b - a) * e))); if (p < 1) raf = requestAnimationFrame(tick); else from.current = value; };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className="tabular-nums">{formatMoney(shown, currency)}</span>;
}

/** Culorile Appearance API trebuie să fie valori reale (nu var()/rgba), deci le citim din tema curentă. */
function buildAppearance(): Appearance {
  const cs = getComputedStyle(document.documentElement); const v = (n: string) => cs.getPropertyValue(n).trim();
  const dark = document.documentElement.dataset.theme === 'dark'; const accent = v('--accent'), border = v('--border');
  return {
    theme: dark ? 'night' : 'flat', labels: 'above',
    variables: { colorPrimary: accent, colorBackground: v('--card'), colorText: v('--fg'), colorTextSecondary: v('--muted'), colorDanger: v('--danger'), fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', borderRadius: '10px', spacingUnit: '4px', fontSizeBase: '15px' },
    rules: {
      '.Input': { border: `1px solid ${border}`, boxShadow: 'none', padding: '12px 14px', transition: 'border-color .15s, box-shadow .15s' },
      '.Input:focus': { border: `1px solid ${accent}`, boxShadow: `0 0 0 3px ${accent}33` },
      '.Input--invalid': { border: `1px solid ${v('--danger')}`, boxShadow: 'none' },
      '.Label': { fontWeight: '500', fontSize: '13px' },
      '.Tab': { border: `1px solid ${border}`, boxShadow: 'none', transition: 'all .15s' },
      '.Tab:hover': { borderColor: accent },
      '.Tab--selected': { borderColor: accent, boxShadow: `0 0 0 2px ${accent}44` },
    },
  };
}

function PayForm({ mode, label, onDone, onError }: { mode: 'payment' | 'setup'; label: string; onDone: (id: string | null) => void; onError?: (m: string) => void }) {
  const stripe = useStripe(); const elements = useElements();
  const [ready, setReady] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (!stripe || !elements || busy) return; setBusy(true); setErr(null);
    const confirmParams = { return_url: `${window.location.origin}/billing?return=1` };
    const res = mode === 'payment' ? await stripe.confirmPayment({ elements, confirmParams, redirect: 'if_required' }) : await stripe.confirmSetup({ elements, confirmParams, redirect: 'if_required' });
    if (res.error) { setErr(res.error.message ?? 'Plata nu a putut fi procesată.'); onError?.(res.error.message ?? ''); setBusy(false); return; }
    const id = 'paymentIntent' in res ? res.paymentIntent?.id ?? null : 'setupIntent' in res ? res.setupIntent?.id ?? null : null;
    onDone(id);
  }
  return (<form onSubmit={submit} className="space-y-4" aria-busy={busy}>
    {!ready && <div className="space-y-3" aria-hidden><div className="skeleton h-11" /><div className="grid grid-cols-2 gap-3"><div className="skeleton h-11" /><div className="skeleton h-11" /></div><div className="skeleton h-11" /></div>}
    <div className={ready ? 'anim-in' : 'h-0 overflow-hidden opacity-0'}><PaymentElement onReady={() => setReady(true)} options={{ layout: { type: 'tabs', defaultCollapsed: false } }} /></div>
    {err && <p role="alert" className="anim-in rounded-lg border border-[var(--danger)] p-3 text-sm text-[var(--danger)]">{err}</p>}
    <button className="btn btn-primary w-full !min-h-12 text-base" disabled={!stripe || !ready || busy}>{busy ? <><span className="spinner" aria-hidden /> Se procesează…</> : <>🔒 {label}</>}</button>
    <p className="text-center text-[11px] text-[var(--muted)]">Datele cardului sunt introduse în câmpuri securizate Stripe și nu ajung pe serverele Relavo.</p>
  </form>);
}

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 22 }, (_, i) => ({ i, dx: `${(Math.random() - 0.5) * 320}px`, dy: `${-60 - Math.random() * 180}px`, rot: `${Math.random() * 720 - 360}deg`, c: ['var(--accent)', 'var(--ok)', 'var(--warn)', '#ff6ab0'][i % 4]!, d: `${Math.random() * 0.25}s` })), []);
  return <div className="confetti pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>{bits.map((b) => <i key={b.i} style={{ background: b.c, animationDelay: b.d, ['--dx' as string]: b.dx, ['--dy' as string]: b.dy, ['--rot' as string]: b.rot }} />)}</div>;
}
function Success({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (<div className="relative py-10 text-center"><Confetti /><div className="check-ring"><svg width="84" height="84" viewBox="0 0 84 84" fill="none" aria-hidden><circle cx="42" cy="42" r="38" fill="var(--ok)" /><path className="check-path" d="M26 43l11 11 21-23" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg></div>
    <h3 className="anim-up mt-5 text-xl font-semibold" style={{ animationDelay: '.5s' }}>{title}</h3><p className="anim-up mx-auto mt-1 max-w-sm text-sm text-[var(--muted)]" style={{ animationDelay: '.6s' }}>{text}</p><div className="anim-up mt-5" style={{ animationDelay: '.7s' }}>{children}</div></div>);
}

export function BillingClient({ plans, state, publishableKey, isOwner, returned, invoices, orgName }: { plans: Plan[]; state: State; publishableKey: string | null; isOwner: boolean; returned: boolean; invoices: Inv[]; orgName: string }) {
  const router = useRouter(); const dialog = useRef<HTMLDialogElement>(null);
  const stripePromise = useMemo<Promise<Stripe | null> | null>(() => (publishableKey ? loadStripe(publishableKey, { locale: 'ro' }) : null), [publishableKey]);
  const [interval, setInterval_] = useState<Interval>(state.interval ?? 'month');
  const [modal, setModal] = useState<'checkout' | 'card' | null>(null); const [selected, setSelected] = useState<Plan | null>(null);
  const [step, setStep] = useState<Step>('loading'); const [secret, setSecret] = useState<string | null>(null); const [amount, setAmount] = useState<{ minor: number; currency: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [appearance, setAppearance] = useState<Appearance | undefined>();
  const active = state.status === 'active' && state.hasStripeSubscription; const price = (p: Plan) => (interval === 'month' ? p.monthly : p.yearly);

  const close = useCallback(() => { dialog.current?.close(); setModal(null); setSecret(null); }, []);
  useEffect(() => { const d = dialog.current; if (!d) return; const h = () => setModal(null); d.addEventListener('close', h); return () => d.removeEventListener('close', h); }, []);

  const poll = useCallback(async () => {
    setStep('confirming');
    for (let i = 0; i < 15; i++) { // starea vine de la Stripe (server-la-server), nu din redirecționare
      const r = await syncPaymentAction(); if (r.ok && r.data.status === 'active') { setStep('done'); router.refresh(); return; }
      if (!r.ok) { setMsg(r.error); setStep('error'); return; } await sleep(2000);
    }
    setStep('timeout'); router.refresh();
  }, [router]);
  useEffect(() => { if (returned && state.pending && state.status !== 'active') { dialog.current?.showModal(); setModal('checkout'); void poll(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function openCheckout(p: Plan) {
    setSelected(p); setMsg(null); setStep('loading'); setSecret(null); setAppearance(buildAppearance()); setModal('checkout'); dialog.current?.showModal();
    const r = await startCheckoutAction(p.code, interval);
    if (!r.ok) { setMsg(r.error); setStep('error'); return; }
    setAmount({ minor: r.data.amountMinor, currency: r.data.currency.toUpperCase() }); setSecret(r.data.clientSecret); setStep('pay');
  }
  async function openCardUpdate() {
    setMsg(null); setStep('loading'); setSecret(null); setAppearance(buildAppearance()); setModal('card'); dialog.current?.showModal();
    const r = await startCardUpdateAction(); if (!r.ok) { setMsg(r.error); setStep('error'); return; } setSecret(r.data.clientSecret); setStep('pay');
  }
  async function finishCard(id: string | null) { setStep('confirming'); if (!id) { setStep('error'); setMsg('Confirmarea cardului a eșuat.'); return; } const r = await finishCardUpdateAction(id); if (r.ok) { setStep('done'); router.refresh(); } else { setMsg(r.error); setStep('error'); } }
  async function changeTo(p: Plan) {
    if (!window.confirm(`Treci la planul ${p.name} (${interval === 'month' ? 'lunar' : 'anual'})? Diferența se calculează proporțional de Stripe și se aplică pe cardul salvat.`)) return;
    setBusy(true); setMsg(null); const r = await changePlanAction(p.code, interval); setBusy(false); if (!r.ok) setMsg(r.error); else router.refresh();
  }
  async function toggleCancel(cancel: boolean) {
    if (cancel && !window.confirm('Anulezi la sfârșitul perioadei plătite? Contul rămâne activ până atunci, iar datele nu se șterg.')) return;
    setBusy(true); setMsg(null); const r = await cancelSubscriptionAction(cancel); setBusy(false); if (!r.ok) setMsg(r.error); else router.refresh();
  }
  const stepIdx = step === 'loading' || step === 'pay' || step === 'error' ? 1 : 2;
  const elementsKey = secret ?? 'none';

  return (<div className="space-y-6">
    {/* Stare curentă */}
    <section className="card anim-up flex flex-wrap items-center justify-between gap-3" aria-label="Starea abonamentului">
      <div><p className="text-xs text-[var(--muted)]">{orgName}</p>
        <p className="text-lg font-semibold">{active ? <>Plan {plans.find((p) => p.code === state.plan)?.name ?? state.plan} <span className="badge badge-ok align-middle">activ</span></> : state.status === 'trialing' ? <>Perioadă de probă <span className="badge badge-warn align-middle">fără plată</span></> : state.status === 'past_due' ? <>Plată eșuată <span className="badge badge-danger align-middle">grație</span></> : <>Abonament inactiv <span className="badge badge-danger align-middle">{state.status}</span></>}</p>
        <p className="text-sm text-[var(--muted)]">{active ? (state.cancelAtPeriodEnd ? `Se închide la ${fmtDay(state.periodEnd)}. Poți relua oricând până atunci.` : `Următoarea reînnoire: ${fmtDay(state.periodEnd)} (${state.interval === 'year' ? 'anual' : 'lunar'}).`) : 'Alege un plan pentru a continua după perioada de probă. Datele tale nu se șterg niciodată dacă expiră abonamentul.'}</p></div>
      {isOwner && state.hasStripeSubscription && <div className="flex flex-wrap gap-2"><button className="btn" onClick={openCardUpdate} disabled={busy}>Actualizează cardul</button>
        {state.cancelAtPeriodEnd ? <button className="btn btn-primary" onClick={() => toggleCancel(false)} disabled={busy}>Reia abonamentul</button> : active && <button className="btn btn-danger" onClick={() => toggleCancel(true)} disabled={busy}>Anulează la final de perioadă</button>}</div>}
    </section>
    {msg && modal === null && <p role="alert" className="card anim-in border-[var(--danger)] text-sm text-[var(--danger)]">{msg}</p>}
    {!publishableKey && <p role="status" className="card text-sm text-[var(--warn)]">Plata online nu este configurată pe acest server (lipsesc cheile Stripe). Planurile sunt afișate informativ.</p>}
    {!isOwner && <p className="card text-sm text-[var(--muted)]">Doar owner-ul organizației poate schimba sau plăti abonamentul.</p>}

    {/* Selector interval */}
    <div className="flex flex-wrap items-center gap-3"><div className="seg" data-pos={interval === 'month' ? 0 : 1} role="group" aria-label="Interval de facturare"><span className="seg-pill" aria-hidden />
      <button type="button" aria-pressed={interval === 'month'} onClick={() => setInterval_('month')}>Lunar</button><button type="button" aria-pressed={interval === 'year'} onClick={() => setInterval_('year')}>Anual</button></div>
      <span className="badge badge-ok">Anual: 2 luni gratuite</span><span className="text-xs text-[var(--muted)]">Prețurile sunt orientative; TVA conform legii, dacă se aplică.</span></div>

    {/* Planuri */}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{plans.map((p, i) => { const cur = active && state.plan === p.code && state.interval === interval; const pr = price(p);
      return (<article key={p.code} className="plan-card card anim-up flex flex-col" style={{ animationDelay: `${i * 70}ms` }} data-current={cur} data-featured={p.code === 'business'} aria-label={`Plan ${p.name}`}>
        <h3 className="text-base font-semibold">{p.name}</h3>
        <p className="mt-2 text-3xl font-bold">{pr ? <Count value={BigInt(pr)} currency={p.currency} /> : 'Personalizat'}</p><p className="text-xs text-[var(--muted)]">{pr ? (interval === 'month' ? 'pe lună' : 'pe an') : 'Pentru nevoi speciale'}</p>
        <ul className="mt-4 flex-1 space-y-1.5 text-sm"><li><b>{p.code === 'enterprise' ? 'Utilizatori configurabili' : `${p.users} utilizatori incluși`}</b></li>{FEATURES.map((f) => <li key={f} className="flex gap-2"><span aria-hidden className="text-[var(--ok)]">✓</span>{f}</li>)}</ul>
        <div className="mt-5">{p.code === 'enterprise' ? <a className="btn w-full" href="mailto:contact@relavo.ro?subject=Relavo%20Enterprise">Contactează-ne</a>
          : cur ? <button className="btn w-full" disabled>Planul curent</button>
          : active ? <button className="btn btn-primary w-full" disabled={!isOwner || busy || !publishableKey || !p.ready} onClick={() => changeTo(p)}>Treci la {p.name}</button>
          : <button className="btn btn-primary w-full" disabled={!isOwner || !publishableKey || !p.ready} onClick={() => openCheckout(p)}>Alege {p.name}</button>}
          {publishableKey && !p.ready && p.code !== 'enterprise' && <p className="mt-1 text-center text-[11px] text-[var(--warn)]">Prețul nu este încă creat în Stripe.</p>}</div></article>); })}</div>

    {/* Facturi */}
    {invoices.length > 0 && <section className="card anim-up overflow-x-auto"><h2 className="mb-2 text-sm font-semibold">Facturile abonamentului Relavo</h2><table className="tbl"><caption className="sr-only">Facturi abonament</caption><thead><tr><th>Număr</th><th>Data</th><th>Sumă</th><th>Stare</th><th></th></tr></thead><tbody>{invoices.map((i) => <tr key={i.id}><td>{i.number ?? i.id}</td><td>{new Date(i.created * 1000).toLocaleDateString('ro-RO')}</td><td>{formatMoney(BigInt(i.amount), i.currency.toUpperCase())}</td><td><span className={`badge ${i.status === 'paid' ? 'badge-ok' : ''}`}>{i.status}</span></td><td>{i.url && <a className="underline" href={i.url} target="_blank" rel="noopener noreferrer">Vezi</a>} {i.pdf && <a className="underline" href={i.pdf} target="_blank" rel="noopener noreferrer">PDF</a>}</td></tr>)}</tbody></table></section>}

    {/* Dialog de plată, în pagina ta */}
    <dialog ref={dialog} className="pay-dialog" aria-labelledby="pay-title" onClick={(e) => { if (e.target === dialog.current && step !== 'confirming') close(); }}>
      <div className="grid md:grid-cols-[1fr_1.2fr]">
        <aside className="relative hidden flex-col justify-between bg-[var(--bg)] p-7 md:flex">
          {/* eslint-disable-next-line @next/next/no-img-element */}<img src="/brand/relavo-logo.png" alt="Relavo" className="brand-logo h-9 w-auto self-start" />
          <div className="anim-up"><p className="text-xs uppercase tracking-wide text-[var(--muted)]">{modal === 'card' ? 'Metodă de plată' : 'Rezumat comandă'}</p>
            {modal === 'checkout' && selected && <><h2 id="pay-title" className="mt-1 text-2xl font-semibold">Plan {selected.name}</h2><p className="text-sm text-[var(--muted)]">{interval === 'month' ? 'Facturare lunară' : 'Facturare anuală'} · {selected.users} utilizatori</p>
              <div className="mt-6 border-t border-[var(--border)] pt-4"><div className="flex justify-between text-sm"><span>Total de plată acum</span><b className="text-lg">{amount ? <Count value={BigInt(amount.minor)} currency={amount.currency} /> : step === 'error' ? '—' : <span className="skeleton inline-block h-5 w-24 align-middle" />}</b></div><p className="mt-1 text-xs text-[var(--muted)]">Se reînnoiește automat. O poți anula oricând.</p></div></>}
            {modal === 'card' && <><h2 id="pay-title" className="mt-1 text-2xl font-semibold">Card nou</h2><p className="text-sm text-[var(--muted)]">Cardul devine metoda implicită pentru reînnoiri. Dacă ai o plată restantă, o reîncercăm automat.</p></>}</div>
          <ul className="space-y-1 text-xs text-[var(--muted)]"><li>🔒 Plată procesată de Stripe</li><li>🛡 Autentificare 3D Secure când o cere banca</li><li>↩ Anulezi oricând, fără taxe ascunse</li></ul></aside>
        <section className="p-6 md:p-8">
          <div className="mb-5 flex items-center justify-between gap-3"><ol className="steps" aria-label="Pași">{['Plan', 'Plată', 'Gata'].map((s, i) => <li key={s} data-on={i <= (step === 'done' ? 2 : stepIdx)} className="flex items-center gap-1.5"><span className="dot">{i < (step === 'done' ? 2 : stepIdx) ? '✓' : i + 1}</span>{s}</li>)}</ol>
            {step !== 'confirming' && <button type="button" className="btn !min-h-8" onClick={close} aria-label="Închide">✕</button>}</div>
          {modal === 'checkout' && selected && <div className="mb-5 flex items-center justify-between rounded-xl bg-[var(--bg)] p-3 text-sm md:hidden"><span><b>Plan {selected.name}</b><br /><span className="text-xs text-[var(--muted)]">{interval === 'month' ? 'lunar' : 'anual'} · {selected.users} utilizatori</span></span><b className="text-base">{amount ? <Count value={BigInt(amount.minor)} currency={amount.currency} /> : '—'}</b></div>}
          <div className="bar mb-6" aria-hidden><i style={{ width: step === 'done' ? '100%' : step === 'confirming' ? '85%' : step === 'pay' ? '55%' : '25%' }} /></div>
          {step === 'loading' && <div className="space-y-3" aria-busy="true" aria-live="polite"><p className="text-sm text-[var(--muted)]"><span className="spinner" aria-hidden /> Pregătim plata securizată…</p><div className="skeleton h-11" /><div className="grid grid-cols-2 gap-3"><div className="skeleton h-11" /><div className="skeleton h-11" /></div><div className="skeleton h-12" /></div>}
          {step === 'pay' && secret && stripePromise && <Elements key={elementsKey} stripe={stripePromise} options={{ clientSecret: secret, appearance, locale: 'ro' }}>
            <div className="anim-in"><PayForm mode={modal === 'card' ? 'setup' : 'payment'} label={modal === 'card' ? 'Salvează cardul' : `Plătește ${amount ? formatMoney(BigInt(amount.minor), amount.currency) : ''}`} onDone={(id) => (modal === 'card' ? void finishCard(id) : void poll())} /></div></Elements>}
          {step === 'confirming' && <div className="py-14 text-center" aria-live="polite" aria-busy="true"><span className="spinner" style={{ width: 32, height: 32, borderWidth: 3 }} aria-hidden /><p className="mt-4 font-medium">Plata este confirmată. Activăm abonamentul…</p><p className="text-sm text-[var(--muted)]">Verificăm starea direct la Stripe; durează câteva secunde.</p></div>}
          {step === 'done' && <Success title={modal === 'card' ? 'Cardul a fost salvat' : 'Abonamentul este activ!'} text={modal === 'card' ? 'Folosim acest card la următoarele reînnoiri.' : 'Mulțumim! Ai acces complet la Relavo. Chitanța ajunge pe email de la Stripe.'}><button className="btn btn-primary" onClick={() => { close(); router.push('/today'); }}>Continuă în Relavo</button></Success>}
          {step === 'timeout' && <div className="py-10 text-center"><h3 className="text-lg font-semibold">Încă procesăm plata</h3><p className="mx-auto mt-2 max-w-sm text-sm text-[var(--muted)]">Banca poate dura câteva momente. Abonamentul se activează automat imediat ce Stripe confirmă; nu este nevoie să plătești din nou.</p><button className="btn mt-4" onClick={close}>Închide</button></div>}
          {step === 'error' && <div className="py-10 text-center" role="alert"><h3 className="text-lg font-semibold text-[var(--danger)]">Nu am putut continua</h3><p className="mx-auto mt-2 max-w-sm text-sm">{msg}</p><button className="btn mt-4" onClick={close}>Închide</button></div>}
        </section></div></dialog>
  </div>);
}
