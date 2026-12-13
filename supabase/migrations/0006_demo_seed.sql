-- Organizație demo (date fictive, clar etichetată, izolată de datele reale). Determinist: aceeași formă la fiecare creare.
create function seed_demo_data(p_org uuid, p_owner uuid) returns void language plpgsql security definer set search_path = public as $$
declare
  names text[] := array['Casa Lemnului','Atelier Nord','Mobila Prim','Instal Confort','Termo Service','Design Interior Alba','Tâmplăria Olteanu','Hotel Bulevard','Clinica Sănătate Plus','Restaurant La Fântână','Agenția Pixel','Consult Expert','Școala Mică Artă','Cabinet Dr. Marin','Pensiunea Valea Verde','Birou Notarial Ionescu','Magazin Modern Home','Studio Fit','Cafeneaua Arta','Imobiliare Sud','Logistic Rapid','Farmacia Centrală','Casa de Modă Elena','Biblioteca Digitală'];
  firsts text[] := array['Andrei','Maria','Ioana','Mihai','Elena','Alex','Cristina','Vlad','Ana','Radu'];
  lasts text[] := array['Popescu','Ionescu','Dumitru','Stan','Georgescu','Marin','Radu','Dobre','Constantin','Matei'];
  sources text[] := array['recomandare','web','telefon','târg','social media'];
  titles text[] := array['Bucătărie la comandă','Dressing și mobilier dormitor','Mobilier birou open-space','Instalație termică','Mentenanță anuală','Reamenajare recepție','Montaj climatizare','Mobilier restaurant','Reparații și service','Consultanță proces'];
  nexts text[] := array['Sună clientul pentru confirmare','Trimite oferta revizuită','Programează vizita de măsurare','Cere aprobarea bugetului','Revino după sărbători'];
  task_titles text[] := array['Trimite oferta actualizată','Sună pentru feedback','Pregătește contractul','Verifică stocul de materiale','Programează măsurătorile','Confirmă avansul','Redactează procesul-verbal de recepție','Revino la client'];
  comp_ids uuid[] := '{}'; open_stages uuid[]; won_stage uuid; lost_stage uuid; pipe uuid; cid uuid; ctid uuid; oid uuid;
  i int; j int; v bigint; roll float; created timestamptz; reasons uuid[]; r record; qid uuid; vid uuid; n bigint; st text; pid uuid; inv uuid; paid_roll float; cur text;
  t1 uuid; t2 uuid; t3 uuid; pr uuid; inv_n int := 0; first_stage uuid;
begin
  perform setseed(0.37);
  perform set_config('relavo.moving', 'on', true); perform set_config('relavo.promise_fn', 'on', true);
  select id into pipe from pipelines where organization_id = p_org and is_default;
  select array_agg(id order by position) into open_stages from stages where pipeline_id = pipe and kind = 'open';
  select id into won_stage from stages where pipeline_id = pipe and kind = 'won'; select id into lost_stage from stages where pipeline_id = pipe and kind = 'lost';
  select array_agg(id) into reasons from loss_reasons where organization_id = p_org; first_stage := open_stages[1];

  insert into products (organization_id, name, sku, unit, price_minor, cost_minor, tax_bp, category, created_by) values
    (p_org,'Proiectare 3D','SRV-001','oră',18000,6000,1900,'Servicii',p_owner),(p_org,'Corp bucătărie MDF','MOB-010','ml',142000,76000,1900,'Mobilier',p_owner),
    (p_org,'Dressing la comandă','MOB-020','mp',98000,52000,1900,'Mobilier',p_owner),(p_org,'Montaj și transport','SRV-010','forfait',120000,60000,1900,'Servicii',p_owner),
    (p_org,'Contract mentenanță anual','SRV-020','an',360000,140000,1900,'Mentenanță',p_owner),(p_org,'Vizită service','SRV-030','buc',25000,9000,1900,'Mentenanță',p_owner);

  for i in 1..24 loop
    insert into companies (organization_id, name, cui, website, source, status, owner_id, created_by, created_at)
    values (p_org, names[i] || ' SRL', (10000000 + i * 137)::text, lower(regexp_replace(translate(names[i], 'ăâîșțĂÂÎȘȚ', 'aaistAAIST'), '[^a-zA-Z]', '', 'g')) || '.ro', sources[1 + floor(random() * 5)::int], 'active', p_owner, p_owner, now() - (random() * 200 || ' days')::interval)
    returning id into cid;
    comp_ids := comp_ids || cid;
    for j in 1..(1 + (i % 2)) loop
      insert into contacts (organization_id, first_name, last_name, position, source, owner_id, created_by, created_at)
      values (p_org, firsts[1 + (i + j) % 10], lasts[1 + (i * j + 3) % 10], case when j = 1 then 'Administrator' else 'Achiziții' end, 'demo', p_owner, p_owner, now() - (random() * 150 || ' days')::interval) returning id into ctid;
      insert into contact_emails (organization_id, contact_id, value, is_primary) values (p_org, ctid, lower(firsts[1 + (i + j) % 10] || '.' || lasts[1 + (i * j + 3) % 10] || i || j) || '@demo.invalid', true);
      insert into contact_phones (organization_id, contact_id, value, is_primary) values (p_org, ctid, '07' || (20000000 + i * 1000 + j)::text, true);
      insert into contact_company_links (organization_id, contact_id, company_id, is_primary) values (p_org, ctid, cid, j = 1);
    end loop;
  end loop;

  -- etichete
  insert into tags (organization_id, name, color, created_by) values (p_org, 'VIP', '#f59e0b', p_owner), (p_org, 'Recomandat', '#16a34a', p_owner), (p_org, 'B2B', '#4338ff', p_owner);
  select id into t1 from tags where organization_id = p_org and name = 'VIP'; select id into t2 from tags where organization_id = p_org and name = 'Recomandat'; select id into t3 from tags where organization_id = p_org and name = 'B2B';
  for i in 1..24 loop
    if i % 6 = 0 then insert into taggings (organization_id, tag_id, entity_type, entity_id) values (p_org, t1, 'company', comp_ids[i]); end if;
    if i % 4 = 0 then insert into taggings (organization_id, tag_id, entity_type, entity_id) values (p_org, t2, 'company', comp_ids[i]); end if;
    if i % 3 = 0 then insert into taggings (organization_id, tag_id, entity_type, entity_id) values (p_org, t3, 'company', comp_ids[i]); end if;
  end loop;

  -- cereri
  for i in 1..44 loop
    insert into leads (organization_id, name, email, phone, company_name, source, status, owner_id, created_by, created_at)
    values (p_org, firsts[1 + i % 10] || ' ' || lasts[1 + (i * 3) % 10], 'lead' || i || '@demo.invalid', '07' || (30000000 + i)::text, names[1 + i % 24] || ' SRL', sources[1 + i % 5],
      case when i <= 6 then 'new' when i % 7 = 0 then 'disqualified' when i % 5 = 0 then 'qualified' else 'converted' end,
      case when i <= 4 then null else p_owner end, p_owner, case when i <= 6 then now() - (i || ' hours')::interval else now() - (random() * 175 || ' days')::interval end);
  end loop;

  -- oportunități
  for i in 1..72 loop
    cid := comp_ids[1 + floor(random() * 24)::int]; v := (3000 + floor(random() * 87000))::bigint * 100; roll := random();
    -- cele închise se nasc mai devreme, ca ciclul de vânzare să se încheie înainte de azi; cele deschise sunt recente
    created := case when roll < 0.58 then now() - ((30 + random() * 150) || ' days')::interval else now() - (random() * 110 || ' days')::interval end;
    insert into opportunities (organization_id, title, company_id, pipeline_id, stage_id, value_minor, currency, owner_id, expected_close_date, created_by, created_at, last_activity_at)
    values (p_org, titles[1 + (i % 10)], cid, pipe, first_stage, v, 'RON', p_owner, (created + interval '30 days')::date, p_owner, created, created) returning id into oid;
    if roll < 0.27 then
      update opportunities set stage_id = won_stage, status = 'won', won_at = least(now() - interval '1 hour', created + ((5 + random() * 35) || ' days')::interval), last_activity_at = least(now(), created + interval '30 days') where id = oid;
    elsif roll < 0.58 then
      update opportunities set stage_id = lost_stage, status = 'lost', lost_at = least(now() - interval '1 hour', created + ((4 + random() * 30) || ' days')::interval), loss_reason_id = reasons[1 + floor(random() * array_length(reasons, 1))::int] where id = oid;
    else
      update opportunities set stage_id = open_stages[1 + floor(random() * 5)::int], next_step = case when random() < 0.65 then nexts[1 + floor(random() * 5)::int] end, next_step_due = case when random() < 0.5 then (current_date + floor(random() * 10)::int) end,
        last_activity_at = now() - (case when random() < 0.2 then 8 + random() * 20 else random() * 6 end || ' days')::interval where id = oid;
    end if;
  end loop;

  -- oferte
  for r in select o.*, s.name as stage_name from opportunities o join stages s on s.id = o.stage_id where o.organization_id = p_org and (o.status = 'won' or random() < 0.6) loop
    n := next_number(p_org, 'quote'); qid := gen_random_uuid(); vid := gen_random_uuid();
    insert into quotes (id, organization_id, number, company_id, opportunity_id, owner_id, currency, created_by, created_at)
      values (qid, p_org, 'OF-' || extract(year from now())::int || '-' || lpad(n::text, 4, '0'), r.company_id, r.id, p_owner, 'RON', p_owner, r.created_at + interval '1 day');
    insert into quote_versions (id, organization_id, quote_id, version_no, currency, created_by, created_at) values (vid, p_org, qid, 1, 'RON', p_owner, r.created_at + interval '1 day');
    update quotes set current_version_id = vid where id = qid;
    insert into quote_items (organization_id, version_id, position, description, qty, unit_price_minor, discount_bp, tax_bp) values
      (p_org, vid, 1, 'Proiectare și execuție', 1, round(r.value_minor / 1.19 * 0.8), 0, 1900), (p_org, vid, 2, 'Montaj și transport', 1, round(r.value_minor / 1.19 * 0.2), 0, 1900);
    if r.status = 'won' then
      update quote_versions set status = 'sent', sent_at = r.created_at + interval '2 days', valid_until = (r.created_at + interval '32 days')::date where id = vid;
      update quote_versions set status = 'accepted', responded_at = r.won_at where id = vid;
      update quotes set accepted_version_id = vid where id = qid;
      insert into quote_acceptances (organization_id, version_id, decision, person_name, person_email, at) values (p_org, vid, 'accepted', 'Reprezentant client', 'contact@demo.invalid', r.won_at);
    elsif r.status = 'lost' then
      update quote_versions set status = 'sent', sent_at = r.created_at + interval '2 days', valid_until = (r.created_at + interval '32 days')::date where id = vid;
      update quote_versions set status = case when random() < 0.5 then 'declined' else 'expired' end, responded_at = r.lost_at where id = vid;
    elsif r.stage_name in ('Ofertă trimisă', 'Negociere') then
      update quote_versions set status = 'sent', sent_at = now() - ((1 + random() * 9) || ' days')::interval, valid_until = (current_date + 20) where id = vid;
    end if;
  end loop;

  -- proiecte din oportunități câștigate
  for r in select o.*, (select accepted_version_id from quotes q where q.opportunity_id = o.id limit 1) as qv from opportunities o where o.organization_id = p_org and o.status = 'won' loop
    roll := random(); st := case when roll < 0.35 then 'done' when roll < 0.7 then 'active' when roll < 0.85 then 'planning' else 'blocked' end;
    insert into projects (organization_id, name, opportunity_id, company_id, owner_id, quote_version_id, status, blocked_reason, due_date, created_by, created_at)
      values (p_org, r.title, r.id, r.company_id, p_owner, r.qv, st, case when st = 'blocked' then 'Așteptăm avansul de la client' end, (r.won_at + interval '30 days')::date, p_owner, r.won_at) returning id into pid;
    insert into project_checklist_items (organization_id, project_id, label, position, done, done_at)
      select p_org, pid, l.label, l.pos, (st in ('done','active') or (st = 'planning' and l.pos <= 3)), case when (st in ('done','active') or (st = 'planning' and l.pos <= 3)) then r.won_at end
      from (values (1,'Contract / ofertă acceptată'),(2,'Avans înregistrat'),(3,'Documente complete'),(4,'Măsurători'),(5,'Materiale aprobate'),(6,'Echipă alocată')) as l(pos, label);
    insert into time_entries (organization_id, project_id, user_id, minutes, cost_per_hour_minor, worked_on, note) values (p_org, pid, p_owner, (120 + floor(random() * 600))::int, 6000, (r.won_at + interval '5 days')::date, 'Lucru pe șantier');
    insert into direct_costs (organization_id, project_id, description, amount_minor, currency, incurred_on, created_by) values (p_org, pid, 'Materiale', round(r.value_minor * 0.35), 'RON', (r.won_at + interval '4 days')::date, p_owner);
  end loop;

  -- facturi și încasări (manual); două în EUR ca să se vadă separarea monedelor
  for r in select o.*, row_number() over (order by o.won_at) as rn from opportunities o where o.organization_id = p_org and o.status = 'won' loop
    continue when random() < 0.25; -- vânzare încă nefacturată
    inv_n := inv_n + 1; cur := case when r.rn in (3, 9) then 'EUR' else 'RON' end;
    insert into external_invoices (organization_id, company_id, number, currency, total_minor, issue_date, due_date, provider, source, created_by, created_at)
      values (p_org, r.company_id, 'DEMO-' || lpad(inv_n::text, 4, '0'), cur, case when cur = 'EUR' then round(r.value_minor / 5.0) else r.value_minor end, least(current_date, (r.won_at + ((2 + floor(random() * 24)) || ' days')::interval)::date), least(current_date, (r.won_at + ((2 + floor(random() * 24)) || ' days')::interval)::date) + 14, 'manual-demo', 'manual', p_owner, r.won_at) returning id into inv;
    paid_roll := random();
    if paid_roll < 0.68 then
      insert into payments (organization_id, invoice_id, amount_minor, currency, paid_on, method, created_by) select p_org, id, total_minor, currency, least(current_date, issue_date + (3 + floor(random() * 15))::int), 'transfer', p_owner from external_invoices where id = inv;
    elsif paid_roll < 0.82 then
      insert into payments (organization_id, invoice_id, amount_minor, currency, paid_on, method, created_by) select p_org, id, round(total_minor * 0.5), currency, least(current_date, issue_date + 6), 'transfer', p_owner from external_invoices where id = inv;
    end if;
  end loop;

  -- sarcini
  for i in 1..26 loop
    insert into tasks (organization_id, title, assignee_id, due_at, priority, status, entity_type, entity_id, created_by, created_at, completed_at)
    values (p_org, task_titles[1 + i % 8], p_owner, now() + ((floor(random() * 14) - 5) || ' days')::interval + ((8 + floor(random() * 9)) || ' hours')::interval, (array['low','normal','normal','high','urgent'])[1 + i % 5],
      case when i % 4 = 0 then 'done' else 'open' end, 'company', comp_ids[1 + i % 24], p_owner, now() - ((i % 20) || ' days')::interval, case when i % 4 = 0 then now() - ((i % 6) || ' days')::interval end);
  end loop;
  -- promisiuni
  for i in 1..11 loop
    insert into promises (organization_id, direction, promised_by, promised_to, what, due_date, internal_owner_id, status, entity_type, entity_id, created_by, created_at)
    values (p_org, case when i % 3 = 0 then 'client' else 'ours' end, case when i % 3 = 0 then names[1 + i] else 'Noi' end, case when i % 3 = 0 then 'Noi' else names[1 + i] end,
      (array['Trimit oferta joi','Montajul începe după avans','Clientul trimite măsurătorile luni','Revin cu preț final','Livrăm materialele marți'])[1 + i % 5], current_date + (i - 4),
      p_owner, case when i = 10 then 'fulfilled' else 'open' end, 'company', comp_ids[1 + i], p_owner, now() - ((i * 2) || ' days')::interval);
  end loop;
  update organizations set onboarding_state = jsonb_build_object('demo', true) where id = p_org;
end $$;
revoke all on function seed_demo_data(uuid, uuid) from public, anon, authenticated;

create function create_demo_organization() returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if exists (select 1 from organizations where created_by = auth.uid() and is_demo) then raise exception 'demo_exists' using errcode = 'P0001'; end if;
  insert into organizations (name, industry, created_by, is_demo, legal_name) values ('Demo · Atelier Mobilier', 'mobilier la comandă', auth.uid(), true, 'Date demonstrative fictive') returning id into v;
  insert into memberships (organization_id, user_id, role) values (v, auth.uid(), 'owner');
  perform seed_org_defaults(v);
  perform seed_demo_data(v, auth.uid());
  insert into audit_logs (organization_id, actor_id, action, entity, entity_id) values (v, auth.uid(), 'organization.demo_created', 'organization', v);
  return v;
end $$;
revoke all on function create_demo_organization() from public, anon; grant execute on function create_demo_organization() to authenticated;
