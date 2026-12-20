\set ON_ERROR_STOP on
-- Disposable PostgreSQL only.
\ir recruitment_requisition_review_acceptance.sql
CREATE TABLE public.hr_job_postings (id uuid PRIMARY KEY, requisition_id uuid, department_id uuid,
  is_published boolean NOT NULL DEFAULT false, published_at timestamptz);
INSERT INTO public.hr_job_postings (id,requisition_id,department_id) VALUES
 ('00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000090','00000000-0000-4000-8000-000000000060'),
 ('00000000-0000-4000-8000-000000000092','00000000-0000-4000-8000-000000000090','00000000-0000-4000-8000-000000000099');
\ir ../20261103_recruitment_publish_saved_posting.sql
SET ROLE authenticated;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000051';
DO $$
BEGIN
  PERFORM public.publish_recruitment_posting('00000000-0000-4000-8000-000000000091');
  RAISE EXCEPTION 'Unauthorized publication' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Recruitment management permission is required' THEN RAISE; END IF;
END;
$$;
SET request.jwt.claim.sub = '00000000-0000-4000-8000-000000000050';
DO $$
BEGIN
  PERFORM public.publish_recruitment_posting('00000000-0000-4000-8000-000000000092');
  RAISE EXCEPTION 'Cross-department publication' USING ERRCODE = '22023';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'An approved requisition for the same department is required' THEN RAISE; END IF;
END;
$$;
SELECT public.publish_recruitment_posting('00000000-0000-4000-8000-000000000091');
SELECT public.publish_recruitment_posting('00000000-0000-4000-8000-000000000091');
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.hr_job_postings WHERE is_published AND published_at IS NOT NULL) <> 1
    OR (SELECT count(*) FROM public.activity_log WHERE entity_type = 'job_posting' AND action = 'published') <> 1
  THEN RAISE EXCEPTION 'Opening did not publish exactly once'; END IF;
END;
$$;
SELECT 'Saved Careers opening publication passed' AS result;
