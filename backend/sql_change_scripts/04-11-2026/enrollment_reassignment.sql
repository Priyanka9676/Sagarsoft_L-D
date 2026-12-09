-- Re-assign a course to the same learner in a new batch once the previous assignment has expired:
-- one enrolment per learner per BATCH instead of one per learner per course.
-- Check the real name of the old constraint first (\d tnt.enrollments); Postgres names the unnamed one
-- enrollments_tenant_id_user_id_course_id_key.
-- Apply this BEFORE the code is deployed: the new insert uses ON CONFLICT (tenant_id, user_id, course_id, batch_id).


ALTER TABLE tnt.enrollments
  DROP CONSTRAINT enrollments_tenant_id_user_id_course_id_key;

ALTER TABLE tnt.enrollments
  ADD CONSTRAINT uq_enrollments_user_course_batch UNIQUE (tenant_id, user_id, course_id, batch_id);


