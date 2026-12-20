\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir client_requirement_intake_local_fixture.sql
CREATE TABLE public.drive_nodes(id uuid PRIMARY KEY, department_id uuid, project_id uuid,
  node_type text, is_trashed boolean NOT NULL DEFAULT false, is_locked boolean NOT NULL DEFAULT false);
CREATE FUNCTION public.can_access_department_drive(actor uuid, department uuid, project uuid) RETURNS boolean LANGUAGE sql AS $$
  SELECT actor = '00000000-0000-4000-8000-000000000062' AND department = '00000000-0000-4000-8000-000000000060'
$$;
ALTER FUNCTION public.has_permission(uuid,text) RENAME TO fixture_drive_previous_permission;
CREATE FUNCTION public.has_permission(actor uuid, permission text) RETURNS boolean LANGUAGE sql AS $$
  SELECT actor = '00000000-0000-4000-8000-000000000062' AND permission IN ('documents.edit','documents.view','documents.bulk_tag')
$$;
GRANT SELECT ON public.drive_nodes TO authenticated;
INSERT INTO public.drive_nodes (id,department_id,project_id,node_type) VALUES
 ('00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000060',NULL,'FILE'),
 ('00000000-0000-4000-8000-000000000092','00000000-0000-4000-8000-000000000060','00000000-0000-4000-8000-000000000095','FILE'),
 ('00000000-0000-4000-8000-000000000093','00000000-0000-4000-8000-000000000060',NULL,'FILE');
\ir ../20261105_vault_document_tags.sql
INSERT INTO public.drive_document_tags (id,label) VALUES ('00000000-0000-4000-8000-000000000099','Fixture tag');
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
DECLARE tag uuid := '00000000-0000-4000-8000-000000000099';
BEGIN
  BEGIN
    PERFORM public.add_drive_document_tag(ARRAY['00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000092']::uuid[],tag);
    RAISE EXCEPTION 'Mixed scopes were tagged' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'All files must be editable in one authorized department and project scope' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.drive_document_tag_links) THEN RAISE EXCEPTION 'A rejected batch changed a file'; END IF;
  IF public.add_drive_document_tag(ARRAY['00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000093']::uuid[],tag) <> 2
  THEN RAISE EXCEPTION 'Authorized batch was not tagged'; END IF;
  IF public.add_drive_document_tag(ARRAY['00000000-0000-4000-8000-000000000091']::uuid[],tag) <> 0
  THEN RAISE EXCEPTION 'Tagging was not idempotent'; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.drive_document_tag_links) THEN RAISE EXCEPTION 'Out-of-scope caller saw tag links'; END IF;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.activity_log WHERE action = 'document_tag_added') <> 2
  THEN RAISE EXCEPTION 'Audit did not record each added tag exactly once'; END IF;
END;
$$;
SELECT 'Vault document tags passed' AS result;
