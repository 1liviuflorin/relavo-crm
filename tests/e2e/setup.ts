// @ts-expect-error modul .mjs fără tipuri
import { resetDb } from '../../scripts/db-reset.mjs';
import { ensureAppRole } from '../helpers/global-setup';
export default async function setup() { await resetDb('relavo_e2e'); await ensureAppRole(); }
