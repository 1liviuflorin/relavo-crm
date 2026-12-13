import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser, commitAs, createUser, pool, setMemberRole, type TestUser } from '../helpers/db';

let alice: TestUser, bob: TestUser, carol: TestUser; // alice=owner A, bob=owner B, carol=sales A
let orgA: string, orgB: string, compA: string, compB: string, fileB: string;

beforeAll(async () => {
  alice = await createUser('alice'); bob = await createUser('bob'); carol = await createUser('carol');
  orgA = (await commitAs(alice, (q) => q('select create_organization($1) as id', ['Firma A']))).rows[0].id;
  orgB = (await commitAs(bob, (q) => q('select create_organization($1) as id', ['Firma B']))).rows[0].id;
  await setMemberRole(orgA, carol, 'sales');
  compA = (await commitAs(alice, (q) => q('insert into companies (organization_id,name,created_by,owner_id) values ($1,$2,$3,$3) returning id', [orgA, 'Client A', alice.id]))).rows[0].id;
  compB = (await commitAs(bob, (q) => q('insert into companies (organization_id,name,created_by,owner_id) values ($1,$2,$3,$3) returning id', [orgB, 'Client B', bob.id]))).rows[0].id;
  fileB = (await commitAs(bob, (q) => q('insert into files (organization_id,bucket_path,size_bytes,mime,uploaded_by) values ($1,$2,10,$3,$4) returning id', [orgB, `${orgB}/doc.pdf`, 'application/pdf', bob.id]))).rows[0].id;
});
afterAll(() => pool.end());

describe('1. izolare între organizații', () => {
  it('A nu vede datele lui B (listare și după ID modificat)', async () => {
    await asUser(alice, async (q) => {
      expect((await q('select id from companies')).rows.map((r) => r.id)).toEqual([compA]);
      expect((await q('select id from companies where id=$1', [compB])).rowCount).toBe(0);
      expect((await q('select id from organizations')).rows.map((r) => r.id)).toEqual([orgA]);
      expect((await q('select id from files where id=$1', [fileB])).rowCount).toBe(0);
      expect((await q('select id from memberships where organization_id=$1', [orgB])).rowCount).toBe(0);
    });
  });
  it('A nu poate insera în organizația B', async () => {
    await asUser(alice, async (q) => {
      await expect(q('insert into companies (organization_id,name,created_by) values ($1,$2,$3)', [orgB, 'Intrus', alice.id])).rejects.toThrow(/row-level security/);
    });
  });
  it('A nu poate modifica sau șterge înregistrările lui B (0 rânduri afectate)', async () => {
    await asUser(alice, async (q) => {
      expect((await q('update companies set name=$1 where id=$2', ['hack', compB])).rowCount).toBe(0);
      expect((await q('delete from companies where id=$1', [compB])).rowCount).toBe(0);
    });
  });
  it('A nu poate muta o înregistrare proprie în org B prin schimbarea organization_id', async () => {
    await asUser(alice, async (q) => {
      await expect(q('update companies set organization_id=$1 where id=$2', [orgB, compA])).rejects.toThrow();
    });
  });
  it('A nu poate crea un fișier cu cale în prefixul lui B', async () => {
    await asUser(alice, async (q) => {
      await expect(q('insert into files (organization_id,bucket_path,size_bytes,mime,uploaded_by) values ($1,$2,1,$3,$4)', [orgA, `${orgB}/x.pdf`, 'text/plain', alice.id])).rejects.toThrow(/check/);
    });
  });
  it('FK compus: legătură contact–companie între organizații este imposibilă', async () => {
    const contactA = (await commitAs(alice, (q) => q('insert into contacts (organization_id,last_name,created_by,owner_id) values ($1,$2,$3,$3) returning id', [orgA, 'Popescu', alice.id]))).rows[0].id;
    await expect(pool.query('insert into contact_company_links (organization_id,contact_id,company_id) values ($1,$2,$3)', [orgA, contactA, compB])).rejects.toThrow(/foreign key/);
  });
  it('tabelul jobs nu este accesibil utilizatorilor', async () => {
    await asUser(alice, async (q) => { await expect(q('select * from jobs')).rejects.toThrow(/permission denied/); });
  });
  it('audit_logs este append-only, chiar și pentru service role/superuser', async () => {
    await expect(pool.query('update audit_logs set action=$1', ['x'])).rejects.toThrow(/append-only/);
    await expect(pool.query('delete from audit_logs')).rejects.toThrow(/append-only/);
  });
  it('utilizator fără membership nu vede nimic', async () => {
    const eve = await createUser('eve');
    await asUser(eve, async (q) => {
      expect((await q('select id from companies')).rowCount).toBe(0);
      expect((await q('select id from organizations')).rowCount).toBe(0);
    });
  });
});

describe('2. invitații și roluri', () => {
  it('sales nu poate invita sau schimba roluri', async () => {
    await asUser(carol, async (q) => {
      await expect(q('select create_invitation($1,$2,$3)', [orgA, 'x@y.ro', 'viewer'])).rejects.toThrow(/forbidden/);
      await expect(q('select change_member_role($1,$2,$3)', [orgA, carol.id, 'owner'])).rejects.toThrow(/forbidden/);
    });
  });
  it('INSERT/UPDATE direct pe memberships este refuzat (auto-promovare imposibilă)', async () => {
    await asUser(carol, async (q) => {
      await expect(q('update memberships set role=$1 where user_id=$2', ['owner', carol.id])).rejects.toThrow(/permission denied/);
      await expect(q('insert into memberships (organization_id,user_id,role) values ($1,$2,$3)', [orgB, carol.id, 'owner'])).rejects.toThrow(/permission denied/);
    });
  });
  it('invitația nu poate acorda rol owner; adminul nu poate invita admini', async () => {
    await asUser(alice, async (q) => { await expect(q('select create_invitation($1,$2,$3)', [orgA, 'x@y.ro', 'owner'])).rejects.toThrow(); });
    const adm = await createUser('adm'); await setMemberRole(orgA, adm, 'admin');
    await asUser(adm, async (q) => { await expect(q('select create_invitation($1,$2,$3)', [orgA, 'x@y.ro', 'admin'])).rejects.toThrow(/admins cannot/); });
  });
  it('invitația se acceptă o singură dată, doar cu emailul potrivit, și expiră', async () => {
    const dan = await createUser('dan');
    const token = (await commitAs(alice, (q) => q('select create_invitation($1,$2,$3) as t', [orgA, dan.email, 'viewer']))).rows[0].t as string;
    const mallory = await createUser('mallory');
    await asUser(mallory, async (q) => { await expect(q('select accept_invitation($1)', [token])).rejects.toThrow(/different email/); });
    await commitAs(dan, (q) => q('select accept_invitation($1)', [token]));
    await asUser(dan, async (q) => { expect((await q('select id from organizations')).rows[0].id).toBe(orgA); });
    await asUser(dan, async (q) => { await expect(q('select accept_invitation($1)', [token])).rejects.toThrow(/invalid or expired/); });
    const erin = await createUser('erin');
    const t2 = (await commitAs(alice, (q) => q("select create_invitation($1,$2,$3,interval '-1 hour') as t", [orgA, erin.email, 'viewer']))).rows[0].t as string;
    await asUser(erin, async (q) => { await expect(q('select accept_invitation($1)', [t2])).rejects.toThrow(/invalid or expired/); });
  });
  it('tokenul nu este stocat în clar', async () => {
    const r = await pool.query('select token_hash from invitations limit 1');
    expect(Buffer.isBuffer(r.rows[0].token_hash)).toBe(true);
    expect(r.rows[0].token_hash.length).toBe(32);
  });
  it('ultimul owner nu poate fi retrogradat', async () => {
    await asUser(alice, async (q) => { await expect(q('select change_member_role($1,$2,$3)', [orgA, alice.id, 'admin'])).rejects.toThrow(/at least one owner/); });
  });
  it('vizibilitatea „own": sales vede toți clienții dar modifică doar pe ai lui', async () => {
    await asUser(carol, async (q) => {
      expect((await q('select id from companies')).rowCount).toBe(1);
      expect((await q('update companies set name=$1 where id=$2', ['x', compA])).rowCount).toBe(0);
    });
  });
  it('viewer poate citi, nu poate crea', async () => {
    const v = await createUser('viewer'); await setMemberRole(orgA, v, 'viewer');
    await asUser(v, async (q) => {
      expect((await q('select id from companies')).rowCount).toBe(1);
      await expect(q('insert into companies (organization_id,name,created_by) values ($1,$2,$3)', [orgA, 'n', v.id])).rejects.toThrow(/row-level security/);
    });
  });
  it('rolul client nu are acces la modulele interne', async () => {
    const cl = await createUser('client'); await setMemberRole(orgA, cl, 'client');
    await asUser(cl, async (q) => { expect((await q('select id from companies')).rowCount).toBe(0); });
  });
});
