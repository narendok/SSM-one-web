\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir vault_document_tags_acceptance.sql
ALTER TABLE public.drive_nodes ADD COLUMN parent_id uuid, ADD COLUMN folder_kind text NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}', ADD COLUMN slug text NOT NULL DEFAULT 'fixture';
ALTER FUNCTION public.has_permission(uuid,text) RENAME TO fixture_move_previous_permission;
CREATE FUNCTION public.has_permission(actor uuid, permission text) RETURNS boolean LANGUAGE sql AS $$
  SELECT public.fixture_move_previous_permission(actor,permission) OR
    (actor = '00000000-0000-4000-8000-000000000062' AND permission = 'documents.bulk_move')
$$;
INSERT INTO public.drive_nodes(id, department_id, project_id, node_type, parent_id, slug)
VALUES
 ('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000060',NULL,'FOLDER','00000000-0000-4000-8000-000000000011','source'),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000060',NULL,'FOLDER','00000000-0000-4000-8000-000000000011','destination'),
 ('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000060','00000000-0000-4000-8000-000000000095','FOLDER','00000000-0000-4000-8000-000000000011','other-project'),
 ('00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000060',NULL,'FILE','00000000-0000-4000-8000-000000000012','collision');
UPDATE public.drive_nodes SET parent_id = '00000000-0000-4000-8000-000000000010',
  slug = CASE WHEN id = '00000000-0000-4000-8000-000000000091' THEN 'report' ELSE 'collision' END
WHERE id IN ('00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000093');
UPDATE public.drive_nodes SET metadata = '{"sales_structured_docx":true}'
WHERE id = '00000000-0000-4000-8000-000000000093';
INSERT INTO public.drive_nodes(id, department_id, node_type, parent_id, slug)
VALUES ('00000000-0000-4000-8000-000000000094','00000000-0000-4000-8000-000000000060','FILE','00000000-0000-4000-8000-000000000010','COLLISION');
\ir ../20261106_vault_sibling_bulk_move.sql
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
DO $$
DECLARE source_id uuid := '00000000-0000-4000-8000-000000000010';
DECLARE destination_id uuid := '00000000-0000-4000-8000-000000000012';
DECLARE first_file uuid := '00000000-0000-4000-8000-000000000091';
BEGIN
  BEGIN
    PERFORM public.move_drive_sibling_files(ARRAY[first_file],source_id,'00000000-0000-4000-8000-000000000013');
    RAISE EXCEPTION 'Cross-project move succeeded' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Choose sibling folders in one authorized department and project scope' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.move_drive_sibling_files(ARRAY[first_file,'00000000-0000-4000-8000-000000000093']::uuid[],source_id,destination_id);
    RAISE EXCEPTION 'Controlled file did not abort batch' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Controlled Sales document locations cannot be changed by bulk move' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.move_drive_sibling_files(ARRAY['00000000-0000-4000-8000-000000000093']::uuid[],source_id,destination_id);
    RAISE EXCEPTION 'Controlled file moved' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Controlled Sales document locations cannot be changed by bulk move' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.move_drive_sibling_files(ARRAY[first_file,'00000000-0000-4000-8000-000000000094']::uuid[],source_id,destination_id);
    RAISE EXCEPTION 'Duplicate name did not abort batch' USING ERRCODE = '22023';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'The destination already has a file or folder with a selected name' THEN RAISE; END IF;
  END;
  IF (SELECT parent_id FROM public.drive_nodes WHERE id = first_file) <> source_id
  THEN RAISE EXCEPTION 'Rejected batch left a partially moved file'; END IF;
  IF public.move_drive_sibling_files(ARRAY[first_file],source_id,destination_id) <> 1
  THEN RAISE EXCEPTION 'Authorized file move failed'; END IF;
END;
$$;
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.drive_nodes WHERE id = '00000000-0000-4000-8000-000000000091'
    AND parent_id = '00000000-0000-4000-8000-000000000012' AND project_id IS NULL)
    OR (SELECT count(*) FROM public.activity_log WHERE action = 'document_moved') <> 1
  THEN RAISE EXCEPTION 'Move did not preserve file scope and audit'; END IF;
END;
$$;
SELECT 'Vault sibling bulk move passed' AS result;
