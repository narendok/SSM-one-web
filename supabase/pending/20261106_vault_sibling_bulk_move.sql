BEGIN;
CREATE FUNCTION public.move_drive_sibling_files(p_files uuid[], p_source uuid, p_destination uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_source public.drive_nodes%ROWTYPE;
  v_destination public.drive_nodes%ROWTYPE;
  v_file public.drive_nodes%ROWTYPE;
  v_seen integer := 0;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor,'documents.bulk_move'),false)
    OR p_source IS NULL OR p_destination IS NULL OR p_source = p_destination
    OR COALESCE(cardinality(p_files),0) NOT BETWEEN 1 AND 50
    OR (SELECT count(DISTINCT id) FROM unnest(p_files) t(id)) <> cardinality(p_files) THEN
    RAISE EXCEPTION 'Bulk move permission and valid files and folders are required';
  END IF;
  PERFORM 1 FROM public.drive_nodes WHERE id IN (p_source,p_destination) ORDER BY id FOR UPDATE;
  SELECT * INTO v_source FROM public.drive_nodes WHERE id = p_source;
  SELECT * INTO v_destination FROM public.drive_nodes WHERE id = p_destination;
  IF v_source.id IS NULL OR v_destination.id IS NULL OR v_source.node_type <> 'FOLDER' OR v_destination.node_type <> 'FOLDER'
    OR v_source.is_locked OR v_destination.is_locked OR v_source.is_trashed OR v_destination.is_trashed
    OR v_source.folder_kind <> 'STANDARD' OR v_destination.folder_kind <> 'STANDARD'
    OR v_source.parent_id IS NULL OR v_source.parent_id IS DISTINCT FROM v_destination.parent_id
    OR v_source.department_id IS NULL OR v_source.department_id IS DISTINCT FROM v_destination.department_id
    OR v_source.project_id IS DISTINCT FROM v_destination.project_id
    OR NOT COALESCE(public.can_access_department_drive(v_actor,v_source.department_id,v_source.project_id),false)
  THEN RAISE EXCEPTION 'Choose sibling folders in one authorized department and project scope'; END IF;

  FOR v_file IN SELECT * FROM public.drive_nodes WHERE id = ANY(p_files) ORDER BY id FOR UPDATE LOOP
    IF v_file.node_type <> 'FILE' OR v_file.is_locked OR v_file.is_trashed
      OR v_file.parent_id IS DISTINCT FROM p_source
      OR v_file.department_id IS DISTINCT FROM v_source.department_id OR v_file.project_id IS DISTINCT FROM v_source.project_id
    THEN RAISE EXCEPTION 'All selected files must be editable in the source folder'; END IF;
    IF COALESCE(v_file.metadata ->> 'sales_structured_docx', 'false') = 'true' THEN
      RAISE EXCEPTION 'Controlled Sales document locations cannot be changed by bulk move';
    END IF;

    IF EXISTS (SELECT 1 FROM public.drive_nodes other
      WHERE other.parent_id = p_destination AND NOT other.is_trashed AND lower(other.slug) = lower(v_file.slug))
    THEN RAISE EXCEPTION 'The destination already has a file or folder with a selected name'; END IF;
    UPDATE public.drive_nodes SET parent_id = p_destination WHERE id = v_file.id;
    v_seen := v_seen + 1;
    INSERT INTO public.activity_log (actor_user_id,module_key,entity_type,entity_id,action,summary,after_data)
    VALUES (v_actor,'documents','drive_node',v_file.id,'document_moved','Moved a document within its Vault scope.',
      jsonb_build_object('source_folder_id',p_source,'destination_folder_id',p_destination,
        'department_id',v_file.department_id,'project_id',v_file.project_id));
  END LOOP;
  IF v_seen <> cardinality(p_files) THEN RAISE EXCEPTION 'One or more selected files are unavailable'; END IF;
  RETURN v_seen;
END;
$$;
REVOKE ALL ON FUNCTION public.move_drive_sibling_files(uuid[],uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.move_drive_sibling_files(uuid[],uuid,uuid) TO authenticated;
COMMIT;
