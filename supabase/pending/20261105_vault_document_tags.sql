BEGIN;
CREATE TABLE public.drive_document_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL UNIQUE CHECK (char_length(btrim(label)) BETWEEN 1 AND 80),
  is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE public.drive_document_tag_links (
  node_id uuid NOT NULL REFERENCES public.drive_nodes(id),
  tag_id uuid NOT NULL REFERENCES public.drive_document_tags(id),
  PRIMARY KEY (node_id, tag_id)
);
ALTER TABLE public.drive_document_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.drive_document_tag_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.drive_document_tags, public.drive_document_tag_links FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.drive_document_tags, public.drive_document_tag_links TO authenticated;
CREATE POLICY drive_document_tags_read ON public.drive_document_tags FOR SELECT TO authenticated USING (
  public.has_role(auth.uid(), 'admin') OR public.has_permission(auth.uid(), 'documents.view') OR public.has_permission(auth.uid(), 'documents.edit') OR public.has_permission(auth.uid(), 'documents.bulk_tag')
);
CREATE POLICY drive_document_tag_links_read ON public.drive_document_tag_links FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.drive_nodes n WHERE n.id = node_id AND NOT n.is_trashed
    AND n.department_id IS NOT NULL AND public.can_access_department_drive(auth.uid(), n.department_id, n.project_id))
);
CREATE FUNCTION public.add_drive_document_tag(p_nodes uuid[], p_tag uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_node public.drive_nodes%ROWTYPE;
  v_department uuid;
  v_project uuid;
  v_seen integer := 0;
  v_changed integer := 0;
  v_inserted integer;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_permission(v_actor,'documents.bulk_tag'), false)
    OR COALESCE(cardinality(p_nodes),0) NOT BETWEEN 1 AND 50
    OR (SELECT count(DISTINCT id) FROM unnest(p_nodes) t(id)) <> cardinality(p_nodes) THEN
    RAISE EXCEPTION 'Bulk tag permission and a valid file selection are required';
  END IF;
  PERFORM 1 FROM public.drive_document_tags WHERE id = p_tag AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an active document tag'; END IF;
  FOR v_node IN SELECT * FROM public.drive_nodes WHERE id = ANY(p_nodes) ORDER BY id FOR UPDATE LOOP
    IF v_node.node_type <> 'FILE' OR v_node.is_trashed OR v_node.is_locked
      OR v_node.department_id IS NULL
      OR NOT COALESCE(public.can_access_department_drive(v_actor,v_node.department_id,v_node.project_id),false)
      OR (v_seen > 0 AND (v_department IS DISTINCT FROM v_node.department_id OR v_project IS DISTINCT FROM v_node.project_id)) THEN
      RAISE EXCEPTION 'All files must be editable in one authorized department and project scope';
    END IF;
    v_department := v_node.department_id;
    v_project := v_node.project_id;
    v_seen := v_seen + 1;
    INSERT INTO public.drive_document_tag_links(node_id,tag_id) VALUES (v_node.id,p_tag) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    v_changed := v_changed + v_inserted;
    IF v_inserted = 1 THEN
      INSERT INTO public.activity_log (actor_user_id,module_key,entity_type,entity_id,action,summary,after_data)
      VALUES (v_actor,'documents','drive_node',v_node.id,'document_tag_added','Added a document tag.',
        jsonb_build_object('tag_id',p_tag,'department_id',v_department,'project_id',v_project));
    END IF;
  END LOOP;
  IF v_seen <> cardinality(p_nodes) THEN RAISE EXCEPTION 'One or more selected files are unavailable'; END IF;
  RETURN v_changed;
END;
$$;
REVOKE ALL ON FUNCTION public.add_drive_document_tag(uuid[],uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_drive_document_tag(uuid[],uuid) TO authenticated;
CREATE UNIQUE INDEX drive_document_tags_normalized_label ON public.drive_document_tags (lower(btrim(label)));
CREATE FUNCTION public.manage_drive_document_tag(p_id uuid, p_label text, p_active boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_id uuid;
  v_label text;
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.has_role(v_actor, 'admin'), false)
    OR NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.user_id = v_actor AND e.employment_status = 'ACTIVE')
    OR p_active IS NULL THEN RAISE EXCEPTION 'Active Platform Owner authorization is required'; END IF;
  IF p_id IS NULL THEN
    IF COALESCE(char_length(btrim(p_label)), 0) NOT BETWEEN 1 AND 80 THEN
      RAISE EXCEPTION 'Enter a valid tag label';
    END IF;
    INSERT INTO public.drive_document_tags(label,is_active) VALUES (btrim(p_label),p_active)
    RETURNING id,label INTO v_id,v_label;
  ELSE
    UPDATE public.drive_document_tags SET is_active = p_active
    WHERE id = p_id AND is_active IS DISTINCT FROM p_active RETURNING id,label INTO v_id,v_label;
    IF NOT FOUND THEN
      IF EXISTS (SELECT 1 FROM public.drive_document_tags WHERE id = p_id) THEN RETURN p_id; END IF;
      RAISE EXCEPTION 'Document tag is unavailable';
    END IF;
  END IF;
  INSERT INTO public.activity_log (actor_user_id,module_key,entity_type,entity_id,action,summary,after_data)
  VALUES (v_actor,'documents','drive_document_tag',v_id,'tag_catalogue_updated','Updated the Vault tag catalogue.',
    jsonb_build_object('label',v_label,'is_active',p_active));
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.manage_drive_document_tag(uuid,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manage_drive_document_tag(uuid,text,boolean) TO authenticated;
COMMIT;
