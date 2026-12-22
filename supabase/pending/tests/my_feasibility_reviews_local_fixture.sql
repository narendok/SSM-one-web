-- Disposable database only. Run after client_requirement_intake_local_fixture.sql
-- and 20261005_client_requirement_intake.sql, before 20261022_my_sales_feasibility_reviews.sql
-- and my_feasibility_reviews_local.sql. Models the read dependencies only.
BEGIN;
ALTER TABLE public.departments ADD COLUMN name text DEFAULT 'HW';
CREATE TABLE public.sales_feasibility_condition_resolutions(
  review_id uuid, reviewer_id uuid, source_revision_id uuid, master_version_id uuid,
  assumptions text, risks text, resolution text
);
COMMIT;
