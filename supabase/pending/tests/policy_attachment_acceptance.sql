\set ON_ERROR_STOP on
\ir policy_version_acceptance.sql
CREATE TABLE public.drive_nodes(id uuid PRIMARY KEY,current_version integer,is_locked boolean,is_trashed boolean,node_type text,sha256_checksum text);
\ir ../20261109_policy_attachment.sql
DO $$
DECLARE node uuid:=gen_random_uuid();
BEGIN
 INSERT INTO public.drive_nodes VALUES(node,3,true,false,'FILE','checksum');
 INSERT INTO public.hr_policies(id,version,published_at,is_active,document_node_id,document_version) VALUES(2,'1',now(),true,node,3);
 INSERT INTO public.hr_policy_acknowledgements(policy_id,employee_id,policy_version) VALUES(2,1,'1');
 UPDATE public.drive_nodes SET current_version=4;
 BEGIN
  INSERT INTO public.hr_policy_acknowledgements(policy_id,employee_id,policy_version) VALUES(2,2,'1');
  RAISE EXCEPTION 'Wrong attachment accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Policy file%' THEN RAISE; END IF; END;
 BEGIN
  UPDATE public.hr_policies SET document_version=4 WHERE id=2;
  RAISE EXCEPTION 'Replaced published attachment' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Publish%' THEN RAISE; END IF; END;
END $$;
