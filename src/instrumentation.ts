export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NODE_ENV !== 'production' || process.env.NEXT_PHASE === 'phase-production-build') return;
  const { checkEnv } = await import('./server/env'); const { log } = await import('./server/log');
  const r = checkEnv(); r.warnings.forEach((w) => log('warn', w));
  if (process.env.SKIP_ENV_CHECK === '1') { log('warn', 'SKIP_ENV_CHECK=1: validarea configurării este dezactivată (doar pentru rulări locale/teste)', { ignoredErrors: r.errors }); return; }
  if (!r.ok) { log('error', 'Configurare invalidă; oprire', { errors: r.errors }); throw new Error('Configurare invalidă: ' + r.errors.join('; ')); }
}
