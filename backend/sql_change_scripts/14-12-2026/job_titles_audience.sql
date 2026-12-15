-- The bands and grades chart: its bands, grades and job titles, and who each course is for. Run grades_bands.sql first.
-- Schema `lms_ss` (KANVAS_LMS_SCHEMA); replace it if your database uses another. Run it BEFORE starting the new
-- backend. Only adds a table, two columns and rows. Safe to re-run.
BEGIN;

ALTER TABLE lms_ss.courses ADD COLUMN IF NOT EXISTS audience_org   varchar(10);                 -- NULL = Tech and Support
ALTER TABLE lms_ss.courses ADD COLUMN IF NOT EXISTS audience_cells json NOT NULL DEFAULT '[]';  -- "bandId:gradeId"

CREATE TABLE IF NOT EXISTS lms_ss.job_titles (
  id           serial       PRIMARY KEY,
  name         varchar(120) NOT NULL UNIQUE,
  org          varchar(10)  NOT NULL,
  band_id      integer      NOT NULL REFERENCES lms_ss.bands (id),
  grade_id     integer      NOT NULL REFERENCES lms_ss.grades (id),
  created_at   timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  modified_at  timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'utc'),
  created_by   bigint,
  modified_by  bigint,
  is_active    boolean      NOT NULL DEFAULT true
);

INSERT INTO lms_ss.bands (name)
SELECT v.name FROM (VALUES (1, 'M'), (2, 'B & A'), (3, 'Doer Lead'), (4, 'Doer'), (5, 'Trainee')) AS v(position, name)
ORDER BY v.position
ON CONFLICT (name) DO NOTHING;

INSERT INTO lms_ss.grades (name)
SELECT v.name FROM (VALUES (1, 'G1'), (2, 'G2'), (3, 'G3'), (4, 'G4')) AS v(position, name)
ORDER BY v.position
ON CONFLICT (name) DO NOTHING;

INSERT INTO lms_ss.job_titles (name, org, band_id, grade_id)
SELECT v.name, v.org, b.id, g.id
FROM (VALUES
  (1, 'Assistant Vice President', 'Tech', 'M', 'G1'),
  (2, 'Vice President (Tech)', 'Tech', 'M', 'G2'),
  (3, 'Senior Vice President (Tech)', 'Tech', 'M', 'G3'),
  (4, 'Executive Vice President', 'Tech', 'M', 'G4'),
  (5, 'Manager (Tech)', 'Tech', 'B & A', 'G1'),
  (6, 'Senior Architect', 'Tech', 'B & A', 'G1'),
  (7, 'Senior Manager (Tech)', 'Tech', 'B & A', 'G2'),
  (8, 'Principal Architect', 'Tech', 'B & A', 'G2'),
  (9, 'Group Manager', 'Tech', 'B & A', 'G3'),
  (10, 'Principal Engineer', 'Tech', 'Doer Lead', 'G1'),
  (11, 'Lead Engineer', 'Tech', 'Doer Lead', 'G2'),
  (12, 'Senior Lead', 'Tech', 'Doer Lead', 'G3'),
  (13, 'Associate Manager', 'Tech', 'Doer Lead', 'G4'),
  (14, 'Architect', 'Tech', 'Doer Lead', 'G4'),
  (15, 'Associate Engineer', 'Tech', 'Doer', 'G1'),
  (16, 'Engineer', 'Tech', 'Doer', 'G2'),
  (17, 'Senior Engineer', 'Tech', 'Doer', 'G3'),
  (18, 'Trainee Engineer', 'Tech', 'Trainee', 'G1'),
  (19, 'Head', 'Support', 'M', 'G1'),
  (20, 'Vice President (Support)', 'Support', 'M', 'G2'),
  (21, 'Senior Vice President (Support)', 'Support', 'M', 'G3'),
  (22, 'Manager (Support)', 'Support', 'B & A', 'G1'),
  (23, 'Senior Manager (Support)', 'Support', 'B & A', 'G2'),
  (24, 'Lead', 'Support', 'Doer Lead', 'G1'),
  (25, 'Assistant Manager', 'Support', 'Doer Lead', 'G2'),
  (26, 'Deputy Manager', 'Support', 'Doer Lead', 'G3'),
  (27, 'Associate', 'Support', 'Doer', 'G1'),
  (28, 'Executive', 'Support', 'Doer', 'G2'),
  (29, 'Senior Executive', 'Support', 'Doer', 'G3'),
  (30, 'Trainee', 'Support', 'Trainee', 'G1')
) AS v(position, name, org, band, grade)
JOIN lms_ss.bands b ON b.name = v.band
JOIN lms_ss.grades g ON g.name = v.grade
ORDER BY v.position
ON CONFLICT (name) DO NOTHING;

COMMIT;
