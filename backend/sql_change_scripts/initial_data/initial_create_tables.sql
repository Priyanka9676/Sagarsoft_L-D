-- All tables and indexes of schema lms_ss, generated from the Python models (the same ones `python -m app.setup_db` creates).
-- For a new, empty schema. Safe to re-run, but a table that already exists is NOT altered: an older database is
-- upgraded with the dated scripts in sql_change_scripts/.
-- Run this first, then initial_roles_and_super_admin.sql.

BEGIN;

CREATE SCHEMA IF NOT EXISTS lms_ss;

CREATE TABLE IF NOT EXISTS lms_ss.notification_templates (
	id BIGSERIAL NOT NULL,
	is_default BOOLEAN DEFAULT false NOT NULL,
	template_key VARCHAR(60) NOT NULL,
	name VARCHAR(120) NOT NULL,
	subject VARCHAR(300) NOT NULL,
	body_html TEXT NOT NULL,
	inapp_title VARCHAR(200),
	inapp_body TEXT,
	email_enabled BOOLEAN,
	inapp_enabled BOOLEAN,
	recipient_groups JSONB,
	reminder_days JSONB,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_tpl_key ON lms_ss.notification_templates (template_key, is_default);

CREATE TABLE IF NOT EXISTS lms_ss.notification_log (
	id BIGSERIAL NOT NULL,
	event_type VARCHAR(60),
	template_key VARCHAR(60),
	channel VARCHAR(10) DEFAULT 'email' NOT NULL,
	entity_type VARCHAR(40),
	entity_id BIGINT,
	recipient_user_id BIGINT,
	notification_id BIGINT,
	to_addrs TEXT,
	cc_addrs TEXT,
	subject VARCHAR(300),
	provider VARCHAR(20),
	status VARCHAR(25) NOT NULL,
	error_message VARCHAR(500),
	dedupe_key VARCHAR(160),
	context JSONB,
	attempts INTEGER DEFAULT 0 NOT NULL,
	sent_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS ix_notif_pending ON lms_ss.notification_log (status, modified_at) WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS ix_notif_recipient ON lms_ss.notification_log (recipient_user_id);

CREATE INDEX IF NOT EXISTS ix_notif_sent ON lms_ss.notification_log (sent_at);

CREATE UNIQUE INDEX IF NOT EXISTS ux_notif_dedupe ON lms_ss.notification_log (recipient_user_id, channel, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS lms_ss.email_settings (
	id SERIAL NOT NULL,
	provider VARCHAR(10) NOT NULL,
	brevo_api_key TEXT,
	sender_email VARCHAR(254),
	sender_name VARCHAR(120),
	smtp_host VARCHAR(253),
	smtp_port INTEGER DEFAULT 587 NOT NULL,
	smtp_username VARCHAR(254),
	smtp_password TEXT,
	smtp_from VARCHAR(254),
	smtp_starttls BOOLEAN DEFAULT true NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS lms_ss.brands (
	id SERIAL NOT NULL,
	display_name TEXT NOT NULL,
	short_name TEXT NOT NULL,
	logo_url VARCHAR(80),
	favicon_url VARCHAR(80),
	primary_color VARCHAR(10) NOT NULL,
	secondary_color VARCHAR(10) NOT NULL,
	accent_color VARCHAR(10),
	login_hero_image_url VARCHAR(80),
	login_headline VARCHAR(35),
	login_tagline TEXT,
	login_feature_points JSONB,
	login_page JSONB,
	support_email TEXT,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS lms_ss.certificate_templates (
	id SERIAL NOT NULL,
	certificate_id UUID NOT NULL,
	version INTEGER DEFAULT '1' NOT NULL,
	name VARCHAR(80) NOT NULL,
	logo VARCHAR(80) NOT NULL,
	background_image VARCHAR(80),
	colors JSON NOT NULL,
	signatures JSON NOT NULL,
	title_text VARCHAR(120) DEFAULT 'CERTIFICATE OF COMPLETION' NOT NULL,
	intro_text VARCHAR(200) DEFAULT 'This is to certify that' NOT NULL,
	show_pass_score BOOLEAN DEFAULT 'true' NOT NULL,
	signature_details JSON DEFAULT '[]' NOT NULL,
	layout VARCHAR(12) DEFAULT 'classic' NOT NULL,
	tenant_logo VARCHAR(80),
	is_current BOOLEAN DEFAULT 'true' NOT NULL,
	is_default BOOLEAN DEFAULT 'false' NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT certificate_templates_certificate_id_version_key UNIQUE (certificate_id, version)
);

CREATE TABLE IF NOT EXISTS lms_ss.scorm_packages (
	id VARCHAR(36) NOT NULL,
	title VARCHAR(300) NOT NULL,
	version VARCHAR(10) NOT NULL,
	launch_file VARCHAR(600) NOT NULL,
	modules JSON DEFAULT '[]' NOT NULL,
	size_bytes INTEGER NOT NULL,
	file_count INTEGER NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS lms_ss.course_categories (
	id SERIAL NOT NULL,
	name VARCHAR(200) NOT NULL,
	description TEXT,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (name)
);

CREATE TABLE IF NOT EXISTS lms_ss.grades (
	id SERIAL NOT NULL,
	name VARCHAR(30) NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (name)
);

CREATE TABLE IF NOT EXISTS lms_ss.bands (
	id SERIAL NOT NULL,
	name VARCHAR(30) NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (name)
);

CREATE TABLE IF NOT EXISTS lms_ss.hr_policies (
	id BIGSERIAL NOT NULL,
	policy_number VARCHAR(60) NOT NULL,
	policy_name VARCHAR(200) NOT NULL,
	category VARCHAR(100),
	department VARCHAR(150),
	location VARCHAR(150),
	description TEXT,
	is_mandatory BOOLEAN DEFAULT false NOT NULL,
	current_version_id BIGINT,
	published_version_id BIGINT,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_hrpol_active_number ON lms_ss.hr_policies (lower(policy_number)) WHERE is_active;

CREATE UNIQUE INDEX IF NOT EXISTS ux_hrpol_active_name ON lms_ss.hr_policies (lower(policy_name)) WHERE is_active;

CREATE TABLE IF NOT EXISTS lms_ss.privileges (
	id BIGSERIAL NOT NULL,
	code VARCHAR(80) NOT NULL,
	name VARCHAR(120) NOT NULL,
	module VARCHAR(40) NOT NULL,
	description VARCHAR(300) DEFAULT '' NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (code),
	UNIQUE (name)
);

CREATE TABLE IF NOT EXISTS lms_ss.roles (
	id BIGSERIAL NOT NULL,
	code VARCHAR(40) NOT NULL,
	name VARCHAR(80) NOT NULL,
	description VARCHAR(300) DEFAULT '' NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (code),
	UNIQUE (name)
);

CREATE TABLE IF NOT EXISTS lms_ss.departments (
	id SERIAL NOT NULL,
	name VARCHAR(120) NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (name)
);

CREATE TABLE IF NOT EXISTS lms_ss.settings (
	id BIGSERIAL NOT NULL,
	key VARCHAR(60) NOT NULL,
	value JSONB NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (key)
);

CREATE TABLE IF NOT EXISTS lms_ss.audit_log (
	id BIGSERIAL NOT NULL,
	actor_user_id BIGINT,
	actor_role VARCHAR(40),
	action VARCHAR(80) NOT NULL,
	entity_type VARCHAR(40),
	entity_id VARCHAR(60),
	outcome VARCHAR(10) DEFAULT 'success' NOT NULL,
	details JSONB,
	ip_address VARCHAR(45),
	user_agent VARCHAR(400),
	request_path VARCHAR(300),
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id)
);

CREATE INDEX IF NOT EXISTS ix_audit_time ON lms_ss.audit_log (created_at);

CREATE TABLE IF NOT EXISTS lms_ss.job_titles (
	id SERIAL NOT NULL,
	name VARCHAR(120) NOT NULL,
	org VARCHAR(10) NOT NULL,
	band_id INTEGER NOT NULL,
	grade_id INTEGER NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (name),
	FOREIGN KEY(band_id) REFERENCES lms_ss.bands (id),
	FOREIGN KEY(grade_id) REFERENCES lms_ss.grades (id)
);

CREATE TABLE IF NOT EXISTS lms_ss.courses (
	id SERIAL NOT NULL,
	code VARCHAR(20) NOT NULL,
	name VARCHAR(200) NOT NULL,
	category VARCHAR(200) NOT NULL,
	audience_org VARCHAR(10),
	audience_cells JSON DEFAULT '[]' NOT NULL,
	level VARCHAR(20),
	description TEXT NOT NULL,
	scorm_package_id VARCHAR(36),
	cover_image VARCHAR(80),
	pass_score INTEGER,
	duration_hours FLOAT,
	quiz_question_count VARCHAR(20),
	cert_valid_months INTEGER,
	certificate_id UUID,
	completion_message TEXT DEFAULT 'Great job! You have completed this course.',
	learning_outcomes JSON DEFAULT '[]' NOT NULL,
	instructor_name VARCHAR(150),
	keywords JSON DEFAULT '[]' NOT NULL,
	bands JSON DEFAULT '[]' NOT NULL,
	grades JSON DEFAULT '[]' NOT NULL,
	delivery_mode VARCHAR(30),
	language VARCHAR(40),
	enrollment_open BOOLEAN DEFAULT 'true' NOT NULL,
	published_at TIMESTAMP WITHOUT TIME ZONE,
	approval_status VARCHAR(10) DEFAULT 'approved' NOT NULL,
	approval_requested_at TIMESTAMP WITHOUT TIME ZONE,
	approved_by BIGINT,
	approved_at TIMESTAMP WITHOUT TIME ZONE,
	rejection_reason VARCHAR(500),
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (code),
	UNIQUE (scorm_package_id),
	FOREIGN KEY(scorm_package_id) REFERENCES lms_ss.scorm_packages (id)
);

CREATE INDEX IF NOT EXISTS ix_lms_ss_courses_category ON lms_ss.courses (category);

CREATE TABLE IF NOT EXISTS lms_ss.role_privileges (
	id BIGSERIAL NOT NULL,
	role_id BIGINT NOT NULL,
	privilege_id BIGINT NOT NULL,
	is_default BOOLEAN DEFAULT false NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT uq_role_privileges UNIQUE (role_id, privilege_id, is_default),
	FOREIGN KEY(role_id) REFERENCES lms_ss.roles (id) ON DELETE CASCADE,
	FOREIGN KEY(privilege_id) REFERENCES lms_ss.privileges (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS lms_ss.users (
	id BIGSERIAL NOT NULL,
	employee_code VARCHAR(60),
	name VARCHAR(150) NOT NULL,
	first_name VARCHAR(100),
	middle_name VARCHAR(100),
	last_name VARCHAR(100),
	mobile_number VARCHAR(20),
	email VARCHAR(255),
	password_hash VARCHAR(100) NOT NULL,
	role_id BIGINT NOT NULL,
	department VARCHAR(120),
	location VARCHAR(120),
	designation VARCHAR(120),
	gender VARCHAR(10),
	manager_user_id BIGINT,
	l2_manager_user_id BIGINT,
	emp_type VARCHAR(20),
	date_of_joining DATE,
	client VARCHAR(120),
	total_experience NUMERIC(4, 1),
	time_zone VARCHAR(64),
	failed_attempts INTEGER DEFAULT 0 NOT NULL,
	locked_until TIMESTAMP WITHOUT TIME ZONE,
	last_login TIMESTAMP WITHOUT TIME ZONE,
	token_epoch INTEGER DEFAULT 0 NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT uq_users_employee_code UNIQUE (employee_code),
	CONSTRAINT uq_users_email UNIQUE (email),
	FOREIGN KEY(role_id) REFERENCES lms_ss.roles (id),
	FOREIGN KEY(manager_user_id) REFERENCES lms_ss.users (id),
	FOREIGN KEY(l2_manager_user_id) REFERENCES lms_ss.users (id)
);

CREATE TABLE IF NOT EXISTS lms_ss.user_notifications (
	id BIGSERIAL NOT NULL,
	user_id BIGINT NOT NULL,
	event_type VARCHAR(60) NOT NULL,
	title VARCHAR(200) NOT NULL,
	message TEXT NOT NULL,
	link VARCHAR(300),
	entity_type VARCHAR(40),
	entity_id VARCHAR(60),
	is_read BOOLEAN DEFAULT false NOT NULL,
	read_at TIMESTAMP WITHOUT TIME ZONE,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(user_id) REFERENCES lms_ss.users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS ix_unotif_user_time ON lms_ss.user_notifications (user_id, created_at);

CREATE INDEX IF NOT EXISTS ix_unotif_entity ON lms_ss.user_notifications (entity_type, entity_id);

CREATE INDEX IF NOT EXISTS ix_unotif_user_unread ON lms_ss.user_notifications (user_id) WHERE is_read = false AND is_active = true;

CREATE TABLE IF NOT EXISTS lms_ss.course_announcements (
	id BIGSERIAL NOT NULL,
	course_id INTEGER,
	batch_id UUID,
	audience_type VARCHAR(20) DEFAULT 'course' NOT NULL,
	audience JSONB,
	audience_label VARCHAR(300) DEFAULT '' NOT NULL,
	priority VARCHAR(10) DEFAULT 'normal' NOT NULL,
	title VARCHAR(200) NOT NULL,
	message TEXT NOT NULL,
	recipient_count INTEGER DEFAULT 0 NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(course_id) REFERENCES lms_ss.courses (id)
);

CREATE INDEX IF NOT EXISTS ix_announce_course ON lms_ss.course_announcements (course_id, created_at);

CREATE TABLE IF NOT EXISTS lms_ss.calendar_events (
	id BIGSERIAL NOT NULL,
	course_id INTEGER NOT NULL,
	batch_id UUID,
	event_type VARCHAR(30) NOT NULL,
	title VARCHAR(200) NOT NULL,
	description TEXT,
	location VARCHAR(200),
	meeting_url VARCHAR(500),
	starts_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	ends_at TIMESTAMP WITHOUT TIME ZONE,
	status VARCHAR(12) DEFAULT 'scheduled' NOT NULL,
	reschedule_count INTEGER DEFAULT 0 NOT NULL,
	previous_starts_at TIMESTAMP WITHOUT TIME ZONE,
	cancel_reason VARCHAR(500),
	cancelled_at TIMESTAMP WITHOUT TIME ZONE,
	cancelled_by BIGINT,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT ck_calendar_events_span CHECK (ends_at IS NULL OR ends_at > starts_at),
	FOREIGN KEY(course_id) REFERENCES lms_ss.courses (id)
);

CREATE INDEX IF NOT EXISTS ix_calendar_start ON lms_ss.calendar_events (starts_at);

CREATE INDEX IF NOT EXISTS ix_calendar_course ON lms_ss.calendar_events (course_id, starts_at);

CREATE TABLE IF NOT EXISTS lms_ss.course_modules (
	id SERIAL NOT NULL,
	course_id INTEGER NOT NULL,
	"order" INTEGER NOT NULL,
	title VARCHAR(200) NOT NULL,
	type VARCHAR(20) NOT NULL,
	duration VARCHAR(40),
	content TEXT DEFAULT '' NOT NULL,
	media VARCHAR(80),
	scorm_package_id VARCHAR(36),
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(course_id) REFERENCES lms_ss.courses (id),
	UNIQUE (scorm_package_id),
	FOREIGN KEY(scorm_package_id) REFERENCES lms_ss.scorm_packages (id)
);

CREATE INDEX IF NOT EXISTS ix_lms_ss_course_modules_course_id ON lms_ss.course_modules (course_id);

CREATE TABLE IF NOT EXISTS lms_ss.hr_policy_versions (
	id BIGSERIAL NOT NULL,
	policy_id BIGINT NOT NULL,
	version_number VARCHAR(20) NOT NULL,
	status VARCHAR(20) DEFAULT 'draft' NOT NULL,
	author VARCHAR(150),
	effective_date DATE,
	expiry_date DATE,
	original_filename VARCHAR(255),
	stored_filename VARCHAR(300),
	storage_path VARCHAR(500),
	file_type VARCHAR(150),
	file_size_bytes BIGINT,
	video_filename VARCHAR(255),
	video_stored_filename VARCHAR(300),
	video_storage_path VARCHAR(500),
	video_file_type VARCHAR(150),
	video_size_bytes BIGINT,
	content TEXT,
	video_url VARCHAR(500),
	uploaded_by BIGINT NOT NULL,
	uploaded_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	approved_by BIGINT,
	approval_date TIMESTAMP WITHOUT TIME ZONE,
	publish_date TIMESTAMP WITHOUT TIME ZONE,
	rejection_reason TEXT,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT uq_hrver_number UNIQUE (policy_id, version_number),
	FOREIGN KEY(policy_id) REFERENCES lms_ss.hr_policies (id) ON DELETE CASCADE,
	FOREIGN KEY(uploaded_by) REFERENCES lms_ss.users (id),
	FOREIGN KEY(approved_by) REFERENCES lms_ss.users (id)
);

CREATE INDEX IF NOT EXISTS ix_hrver_status ON lms_ss.hr_policy_versions (status);

CREATE TABLE IF NOT EXISTS lms_ss.refresh_tokens (
	id BIGSERIAL NOT NULL,
	user_id BIGINT NOT NULL,
	family_id UUID NOT NULL,
	token_hash CHAR(64) NOT NULL,
	expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	used_at TIMESTAMP WITHOUT TIME ZONE,
	revoked_at TIMESTAMP WITHOUT TIME ZONE,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(user_id) REFERENCES lms_ss.users (id) ON DELETE CASCADE,
	UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS ix_refresh_user ON lms_ss.refresh_tokens (user_id);

CREATE INDEX IF NOT EXISTS ix_refresh_family ON lms_ss.refresh_tokens (family_id);

CREATE TABLE IF NOT EXISTS lms_ss.batches (
	id BIGSERIAL NOT NULL,
	batch_id UUID NOT NULL,
	course_id INTEGER NOT NULL,
	user_id BIGINT NOT NULL,
	name VARCHAR(150) NOT NULL,
	start_date DATE NOT NULL,
	end_date DATE NOT NULL,
	due_date DATE,
	status VARCHAR(20) DEFAULT 'scheduled' NOT NULL,
	has_approval BOOLEAN DEFAULT false NOT NULL,
	approved_by BIGINT,
	approved_at TIMESTAMP WITHOUT TIME ZONE,
	rejection_reason VARCHAR(500),
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	CHECK (end_date > start_date),
	CHECK (due_date IS NULL OR due_date BETWEEN start_date AND end_date),
	UNIQUE (batch_id, user_id),
	FOREIGN KEY(course_id) REFERENCES lms_ss.courses (id),
	FOREIGN KEY(user_id) REFERENCES lms_ss.users (id)
);

CREATE INDEX IF NOT EXISTS ix_batches_batch ON lms_ss.batches (batch_id);

CREATE INDEX IF NOT EXISTS ix_batches_status ON lms_ss.batches (status);

CREATE INDEX IF NOT EXISTS ix_batches_user ON lms_ss.batches (user_id);

CREATE TABLE IF NOT EXISTS lms_ss.enrollment_requests (
	id BIGSERIAL NOT NULL,
	user_id BIGINT NOT NULL,
	course_id INTEGER NOT NULL,
	status VARCHAR(20) NOT NULL,
	note VARCHAR(500),
	decided_by BIGINT,
	decided_at TIMESTAMP WITHOUT TIME ZONE,
	rejection_reason VARCHAR(500),
	batch_id UUID,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(user_id) REFERENCES lms_ss.users (id),
	FOREIGN KEY(course_id) REFERENCES lms_ss.courses (id)
);

CREATE INDEX IF NOT EXISTS ix_enrollment_requests_course ON lms_ss.enrollment_requests (course_id);

CREATE INDEX IF NOT EXISTS ix_enrollment_requests_status ON lms_ss.enrollment_requests (status);

CREATE UNIQUE INDEX IF NOT EXISTS uq_enrollment_requests_open ON lms_ss.enrollment_requests (user_id, course_id) WHERE status IN ('waiting_manager', 'waiting_batch');

CREATE TABLE IF NOT EXISTS lms_ss.quiz_questions (
	id SERIAL NOT NULL,
	course_id INTEGER NOT NULL,
	module_id INTEGER,
	type VARCHAR(20) NOT NULL,
	category VARCHAR(80) NOT NULL,
	text TEXT NOT NULL,
	options JSON NOT NULL,
	correct_index INTEGER NOT NULL,
	correct_indices JSON,
	marks INTEGER NOT NULL,
	explanation TEXT DEFAULT '' NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(course_id) REFERENCES lms_ss.courses (id),
	FOREIGN KEY(module_id) REFERENCES lms_ss.course_modules (id)
);

CREATE INDEX IF NOT EXISTS ix_lms_ss_quiz_questions_module_id ON lms_ss.quiz_questions (module_id);

CREATE INDEX IF NOT EXISTS ix_lms_ss_quiz_questions_course_id ON lms_ss.quiz_questions (course_id);

CREATE TABLE IF NOT EXISTS lms_ss.hr_policy_workflow_history (
	id BIGSERIAL NOT NULL,
	policy_version_id BIGINT NOT NULL,
	action VARCHAR(30) NOT NULL,
	old_status VARCHAR(20),
	new_status VARCHAR(20),
	comment TEXT,
	actor_id BIGINT NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(policy_version_id) REFERENCES lms_ss.hr_policy_versions (id) ON DELETE CASCADE,
	FOREIGN KEY(actor_id) REFERENCES lms_ss.users (id)
);

CREATE INDEX IF NOT EXISTS ix_hrhist_version ON lms_ss.hr_policy_workflow_history (policy_version_id, created_at);

CREATE TABLE IF NOT EXISTS lms_ss.hr_policy_acknowledgements (
	id BIGSERIAL NOT NULL,
	policy_version_id BIGINT NOT NULL,
	user_id BIGINT NOT NULL,
	viewed_at TIMESTAMP WITHOUT TIME ZONE,
	acknowledged_at TIMESTAMP WITHOUT TIME ZONE,
	video_position FLOAT,
	video_watched_at TIMESTAMP WITHOUT TIME ZONE,
	ip_address VARCHAR(45),
	user_agent VARCHAR(500),
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT uq_hrack UNIQUE (policy_version_id, user_id),
	FOREIGN KEY(policy_version_id) REFERENCES lms_ss.hr_policy_versions (id) ON DELETE CASCADE,
	FOREIGN KEY(user_id) REFERENCES lms_ss.users (id)
);

CREATE INDEX IF NOT EXISTS ix_hrack_user ON lms_ss.hr_policy_acknowledgements (user_id);

CREATE TABLE IF NOT EXISTS lms_ss.enrollments (
	id BIGSERIAL NOT NULL,
	user_id BIGINT NOT NULL,
	course_id INTEGER NOT NULL,
	batch_id UUID,
	status VARCHAR(12) DEFAULT 'enrolled' NOT NULL,
	progress_pct SMALLINT DEFAULT 0 NOT NULL,
	started_at TIMESTAMP WITHOUT TIME ZONE,
	completed_at TIMESTAMP WITHOUT TIME ZONE,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	CHECK (progress_pct BETWEEN 0 AND 100),
	CONSTRAINT uq_enrollments_user_course_batch UNIQUE (user_id, course_id, batch_id),
	FOREIGN KEY(batch_id, user_id) REFERENCES lms_ss.batches (batch_id, user_id),
	FOREIGN KEY(user_id) REFERENCES lms_ss.users (id),
	FOREIGN KEY(course_id) REFERENCES lms_ss.courses (id)
);

CREATE INDEX IF NOT EXISTS ix_enr_status ON lms_ss.enrollments (status);

CREATE INDEX IF NOT EXISTS ix_enr_course ON lms_ss.enrollments (course_id);

CREATE INDEX IF NOT EXISTS ix_enr_batch ON lms_ss.enrollments (batch_id);

CREATE INDEX IF NOT EXISTS ix_enr_user ON lms_ss.enrollments (user_id);

CREATE TABLE IF NOT EXISTS lms_ss.module_progress (
	id BIGSERIAL NOT NULL,
	enrollment_id BIGINT NOT NULL,
	module_id INTEGER NOT NULL,
	status VARCHAR(12),
	video_position_seconds INTEGER,
	last_accessed_at TIMESTAMP WITHOUT TIME ZONE,
	completed_at TIMESTAMP WITHOUT TIME ZONE,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (enrollment_id, module_id),
	FOREIGN KEY(enrollment_id) REFERENCES lms_ss.enrollments (id) ON DELETE CASCADE,
	FOREIGN KEY(module_id) REFERENCES lms_ss.course_modules (id)
);

CREATE TABLE IF NOT EXISTS lms_ss.scorm_progress (
	id BIGSERIAL NOT NULL,
	enrollment_id BIGINT NOT NULL,
	package_id VARCHAR(36) NOT NULL,
	sco_id VARCHAR(120) DEFAULT '' NOT NULL,
	lesson_location VARCHAR(255) DEFAULT '' NOT NULL,
	lesson_status VARCHAR(20) DEFAULT 'not attempted' NOT NULL,
	score_raw VARCHAR(20) DEFAULT '' NOT NULL,
	score_min VARCHAR(20) DEFAULT '' NOT NULL,
	score_max VARCHAR(20) DEFAULT '' NOT NULL,
	score FLOAT,
	quiz_score FLOAT,
	quiz_pass_score FLOAT,
	quiz_passed BOOLEAN,
	total_time VARCHAR(20) DEFAULT '0000:00:00.00' NOT NULL,
	suspend_data TEXT DEFAULT '' NOT NULL,
	local_storage TEXT,
	completed_at TIMESTAMP WITHOUT TIME ZONE,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	CHECK (length(suspend_data) <= 64000),
	UNIQUE (enrollment_id, package_id, sco_id),
	FOREIGN KEY(enrollment_id) REFERENCES lms_ss.enrollments (id) ON DELETE CASCADE,
	FOREIGN KEY(package_id) REFERENCES lms_ss.scorm_packages (id)
);

CREATE INDEX IF NOT EXISTS ix_scorm_pkg ON lms_ss.scorm_progress (package_id);

CREATE TABLE IF NOT EXISTS lms_ss.quiz_attempts (
	id BIGSERIAL NOT NULL,
	enrollment_id BIGINT NOT NULL,
	module_id INTEGER,
	attempt_no INTEGER NOT NULL,
	score_pct NUMERIC(5, 2) NOT NULL,
	total_marks INTEGER NOT NULL,
	scored_marks INTEGER NOT NULL,
	passed BOOLEAN NOT NULL,
	question_ids JSONB NOT NULL,
	answers JSONB NOT NULL,
	submitted_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	CHECK (attempt_no > 0),
	FOREIGN KEY(enrollment_id) REFERENCES lms_ss.enrollments (id) ON DELETE CASCADE,
	FOREIGN KEY(module_id) REFERENCES lms_ss.course_modules (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_quiz_module_attempt ON lms_ss.quiz_attempts (enrollment_id, module_id, attempt_no) WHERE module_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_quiz_final_attempt ON lms_ss.quiz_attempts (enrollment_id, attempt_no) WHERE module_id IS NULL;

CREATE TABLE IF NOT EXISTS lms_ss.certificates (
	id BIGSERIAL NOT NULL,
	enrollment_id BIGINT NOT NULL,
	user_id BIGINT NOT NULL,
	course_id INTEGER NOT NULL,
	number VARCHAR(80) NOT NULL,
	learner_name VARCHAR(150) NOT NULL,
	course_name VARCHAR(200) NOT NULL,
	certificate_templates_id INTEGER NOT NULL,
	score NUMERIC(5, 2),
	valid_until DATE,
	issued_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (enrollment_id),
	FOREIGN KEY(enrollment_id) REFERENCES lms_ss.enrollments (id),
	FOREIGN KEY(user_id) REFERENCES lms_ss.users (id),
	UNIQUE (number),
	FOREIGN KEY(certificate_templates_id) REFERENCES lms_ss.certificate_templates (id)
);

CREATE INDEX IF NOT EXISTS ix_cert_issued ON lms_ss.certificates (issued_at);

CREATE TABLE IF NOT EXISTS lms_ss.course_feedback (
	id BIGSERIAL NOT NULL,
	enrollment_id BIGINT NOT NULL,
	user_id BIGINT NOT NULL,
	course_id INTEGER NOT NULL,
	ratings JSONB NOT NULL,
	overall_rating VARCHAR(10) NOT NULL,
	improvement_text TEXT,
	submitted_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	modified_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	created_by BIGINT,
	modified_by BIGINT,
	is_active BOOLEAN DEFAULT true NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (enrollment_id),
	FOREIGN KEY(enrollment_id) REFERENCES lms_ss.enrollments (id),
	FOREIGN KEY(user_id) REFERENCES lms_ss.users (id)
);

CREATE INDEX IF NOT EXISTS ix_fb_course ON lms_ss.course_feedback (course_id);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrpol_published_version' AND conrelid = 'lms_ss.hr_policies'::regclass) THEN
    ALTER TABLE lms_ss.hr_policies ADD CONSTRAINT fk_hrpol_published_version FOREIGN KEY(published_version_id) REFERENCES lms_ss.hr_policy_versions (id);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_hrpol_current_version' AND conrelid = 'lms_ss.hr_policies'::regclass) THEN
    ALTER TABLE lms_ss.hr_policies ADD CONSTRAINT fk_hrpol_current_version FOREIGN KEY(current_version_id) REFERENCES lms_ss.hr_policy_versions (id);
  END IF;
END $$;

COMMIT;
