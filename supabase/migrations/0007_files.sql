alter table files add column file_name text;

-- Ștergerea logică trece prin funcții cu verificări explicite: politicile de citire ascund rândurile șterse,
-- iar PostgreSQL ar respinge un UPDATE direct care face noul rând invizibil.
create function archive_companies(p_ids uuid[]) returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  for r in select id, organization_id from companies c where c.id = any(p_ids) and c.deleted_at is null
           and row_visible(c.organization_id, 'companies', 'delete', c.owner_id) and org_writable(c.organization_id) for update loop
    update companies set deleted_at = now(), status = 'archived' where id = r.id; n := n + 1;
    insert into audit_logs (organization_id, actor_id, action, entity, entity_id) values (r.organization_id, auth.uid(), 'company.archived', 'company', r.id);
  end loop;
  return n;
end $$;
create function delete_file(p_id uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare f files;
begin
  select * into f from files where id = p_id and deleted_at is null for update;
  if not found or permission_scope(f.organization_id, 'files', 'delete') is null or not org_writable(f.organization_id) then return false; end if;
  update files set deleted_at = now() where id = p_id;
  insert into audit_logs (organization_id, actor_id, action, entity, entity_id) values (f.organization_id, auth.uid(), 'file.deleted', 'file', p_id);
  return true;
end $$;
revoke all on function archive_companies(uuid[]), delete_file(uuid) from public, anon;
grant execute on function archive_companies(uuid[]), delete_file(uuid) to authenticated;
