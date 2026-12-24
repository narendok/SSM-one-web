\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
CREATE TABLE public.hr_policies(id int PRIMARY KEY, policy_code text,version text,title text,summary text,document_node_id uuid,published_at timestamptz,is_active boolean);
CREATE TABLE public.hr_policy_acknowledgements(policy_id int,employee_id int,acknowledged_at timestamptz DEFAULT now(), UNIQUE(policy_id,employee_id));
INSERT INTO public.hr_policies(id,policy_code,version,published_at,is_active) VALUES(1,'HR','2',now(),true);
INSERT INTO public.hr_policy_acknowledgements(policy_id,employee_id) VALUES (1,1);
\ir ../20261108_policy_version.sql
DO $$
BEGIN
 IF NOT EXISTS(SELECT FROM public.hr_policy_acknowledgements WHERE policy_version IS NULL) THEN RAISE EXCEPTION 'Legacy changed'; END IF;
 BEGIN
 INSERT INTO public.hr_policy_acknowledgements(policy_id,employee_id,policy_version) VALUES(1,1,'1');
 RAISE EXCEPTION 'Accepted stale' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 INSERT INTO public.hr_policy_acknowledgements(policy_id,employee_id,policy_version) VALUES(1,1,'2');
 BEGIN
 INSERT INTO public.hr_policy_acknowledgements(policy_id,employee_id,policy_version) VALUES(1,1,'2');
 RAISE EXCEPTION 'Duplicate' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 UPDATE public.hr_policies SET summary='replacement';
 RAISE EXCEPTION 'Edited published content' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 UPDATE public.hr_policies SET is_active=false;
 BEGIN
 INSERT INTO public.hr_policy_acknowledgements(policy_id,employee_id,policy_version) VALUES(1,2,'2');
 RAISE EXCEPTION 'Accepted inactive' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN NULL; END;
END $$;
