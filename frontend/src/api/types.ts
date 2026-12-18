// Types mirror specs/lms_api_contract.md (camelCase JSON).

export type RoleCode = "employee" | "admin" | "hr" | "manager" | "super_admin" | "l_and_d";

export interface Me {
  id: number;
  /** null for email-only users */
  employeeCode?: string | null;
  name: string;
  role: RoleCode;
  /** logoUrl: the tenant's application logo (a path on the API host), when it has one */
  /** timeZone: the organisation's time zone (IANA name), what users who have not chosen their own see times in */
  tenant: { id: number; code: string; name: string; logoUrl?: string | null; timeZone?: string };
  privileges: string[];
  /** the user's own time zone (IANA name); null = the organisation's */
  timeZone?: string | null;
}

/** GET /api/brands/by-host: the branding of the domain the visitor is on (public). */
export interface Brand {
  /** false: the domain is unknown or switched off (the API still answers 200; every other field is then null) */
  isUserDomainActive?: boolean;
  /** null while the tenant has no brand row yet */
  brandId?: number | null;
  host: string;
  /** the tenant's own name: the browser tab title (null for a host with no tenant row) */
  tenantName?: string | null;
  displayName: string;
  shortName: string;
  /** logo, icon and hero picture are file names such as `acme-logo.png`; each is fetched with GET /api/brands/{brandId}?image=<file name> (public) */
  logoUrl?: string | null;
  faviconUrl?: string | null;
  /** null for a host that is let through without a stored brand (e.g. localhost in development): keep the app's default colours */
  primaryColor?: string | null;
  secondaryColor?: string | null;
  accentColor?: string | null;
  loginHeroImageUrl?: string | null;
  loginHeadline?: string | null;
  loginTagline?: string | null;
  /** a list, or an object keyed "1", "2", ... (read in key order) */
  loginFeaturePoints?: unknown[] | Record<string, unknown> | null;
  /** the sign-in layout and extra wording from the Branding page; null when never saved (the classic layout) */
  loginPage?: BrandLoginPage | null;
  supportEmail?: string | null;
}

/** The sign-in page's layout and extra wording. Empty strings: not shown (or the default text). */
export interface BrandLoginPage {
  /** bold: big headline on the accent colour, numbered points, a cut-corner card; centered ("Glass" on the Branding
   *  page): the headline and the form on a see-through panel over a full-page background, placed by cardPosition */
  template: "classic" | "bold" | "centered";
  /** small capitals above the headline */
  eyebrow: string;
  cardTitle: string;
  cardSubtitle: string;
  /** under the form */
  helpText: string;
  /** bold only: the foot of the brand panel */
  footerText: string;
  /** bold only: a tape-measure strip along the foot of the brand panel */
  ruler: boolean;
  /** the login hero image behind the brand panel only, or behind the whole page */
  pictureFill?: "panel" | "page";
  /** the logo's place at the top of the brand panel (of the page when the card is centred) */
  logoPosition?: "left" | "center" | "right";
  /** the sign-in card's side; center: the logo and the card on the full background, without the headline and paragraph */
  cardPosition?: "left" | "center" | "right";
}

export interface LoginBody {
  /** employee ID or email */
  identifier: string;
  password: string;
}
export interface LoginResponse {
  accessToken: string;
  expiresIn: number;
  user: Me;
}
export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export type EmpType = "Permanent" | "Contract" | "Intern";

export interface LmsUser {
  id: number;
  /** null for email-only users (e.g. the tenant admin) */
  employeeCode?: string | null;
  /** display name: "first [middle] last" */
  name: string;
  /** null for single-name users such as the tenant admin */
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  email?: string | null;
  roleCode: RoleCode;
  department?: string | null;
  location?: string | null;
  designation?: string | null;
  gender?: "male" | "female" | "other" | null;
  managerUserId?: number | null;
  /** name of the person in managerUserId ("Reporting To"), for display */
  managerName?: string | null;
  l2ManagerUserId?: number | null;
  l2ManagerName?: string | null;
  empType?: EmpType | null;
  /** yyyy-mm-dd */
  dateOfJoining?: string | null;
  client?: string | null;
  /** years */
  totalExperience?: number | null;
  isActive: boolean;
  /** present when the list was requested with courseId */
  alreadyAssigned?: boolean;
  assignedReason?: "enrolled" | "completed" | "pending_batch" | null;
  assignedBatchName?: string | null;
}
/** GET /lms/users page; the counters cover the whole filter (not the page) and need courseId. */
export interface UsersPage extends Paged<LmsUser> {
  eligibleCount?: number;
  assignedCount?: number;
}
/** Result of a saved bulk upload (a file with problems is refused with a 422 instead, so nothing here is partial). */
export interface UserImportResult {
  created: number;
  updated: number;
  /** matched an existing user and nothing differed */
  skipped: number;
  /** "Row 4: ..." for every value the server changed or ignored to match its lists */
  corrections?: string[];
}
/** What an employee sync from Microsoft did, or would do (`dryRun`). */
export interface AzureSyncResult {
  dryRun: boolean
  accounts: number
  created: number
  updated: number
  deactivated: number
  unchanged: number
  ignored: number
  skipped: string[]
  newUsers: { name: string; email: string }[]
  deactivatedUsers: { name: string; email: string }[]
}
export interface UserFilterOptions {
  locations: string[];
  departments: string[];
  /** the bands and grades chart's names, in chart order */
  bands?: string[];
  grades?: string[];
}
export interface UserInput {
  /** optional when an email is given; the backend adds the tenant prefix */
  employeeCode?: string;
  /** full display name */
  name: string;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  email?: string;
  roleCode: RoleCode;
  department?: string;
  location?: string;
  designation?: string;
  gender?: "male" | "female" | "other";
  /** "Reporting to": an active admin, HR or manager of the tenant; optional, null clears it on an edit */
  managerUserId?: number | null;
  l2ManagerUserId?: number | null;
  empType?: EmpType | null;
  dateOfJoining?: string | null;
  client?: string | null;
  totalExperience?: number | null;
}
/** One entry of the "Reporting to" dropdown (GET /lms/users/reporting-to). */
export interface ReportingToOption {
  id: number;
  name: string;
  roleCode: RoleCode;
  roleName: string;
}
export type CreatedUser = LmsUser & { temporaryPassword: string };

export interface Role {
  id: number;
  code: RoleCode;
  name: string;
  privileges: string[];
}
export interface Privilege {
  id: number;
  code: string;
  name: string;
  module: string;
  description?: string;
}
export interface LmsSettings {
  batchApprovalRequired: boolean;
  certValidMonths: number;
}

export type NotificationChannel = "email" | "in_app";
/** One row of the notification history: one recipient, one channel. */
export interface NotificationLogItem {
  id: number;
  eventType: string;
  /** the type's display name ("Course Enrollment") */
  eventName?: string | null;
  channel?: NotificationChannel;
  recipientName?: string | null;
  /** the e-mail address, else the recipient's name */
  recipient?: string | null;
  /** e-mail subject / in-app title */
  subject?: string | null;
  status: string;
  errorMessage?: string | null;
  attempts?: number;
  /** in-app only: when the recipient read it (null: unread) */
  readAt?: string | null;
  canResend?: boolean;
  createdAt: string;
}
export interface NotificationLogSummary {
  total: number;
  sent: number;
  pending: number;
  failed: number;
  skipped: number;
  inAppRead: number;
  inAppUnread: number;
  byChannelAndStatus: { channel: NotificationChannel; status: string; count: number }[];
}

/** One in-app notification of the signed-in user (the bell). */
export interface InboxItem {
  id: number;
  eventType: string;
  eventName: string;
  title: string;
  message: string;
  /** a path of this app to open, e.g. /my-learning/42 */
  link?: string | null;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
}
export interface InboxPage extends Paged<InboxItem> {
  unreadCount: number;
}
export type InboxFilter = "all" | "unread" | "read";

export type RecipientGroup = "learner" | "reporting_manager" | "admin" | "hr";
export type NotificationTrigger = "automatic" | "scheduled" | "manual";
/** One notification type as configured for the organisation. */
export interface NotificationType {
  eventType: string;
  name: string;
  description: string;
  trigger: NotificationTrigger;
  isCustomized: boolean;
  isEnabled: boolean;
  emailEnabled: boolean;
  inappEnabled: boolean;
  recipientGroups: RecipientGroup[];
  allowedRecipientGroups: RecipientGroup[];
  supportsReminders: boolean;
  /** days before the date, largest first */
  reminderDays: number[];
  subject: string;
  bodyHtml: string;
  inappTitle: string;
  inappBody: string;
  placeholders: string[];
}
/** Admin Panel > Email Settings. The API key and password are never sent back, only whether one is stored. */
export interface EmailSettings {
  saved: boolean;
  provider: "brevo" | "smtp";
  hasBrevoApiKey: boolean;
  senderEmail: string;
  senderName: string;
  smtpHost: string;
  smtpPort: number;
  smtpUsername: string;
  hasSmtpPassword: boolean;
  smtpFrom: string;
  smtpStarttls: boolean;
  /** false: notifications are in-app only */
  emailOn: boolean;
  /** the settings in effect are complete enough to send */
  configured: boolean;
}
/** An empty key or password keeps the stored one. */
export interface EmailSettingsInput extends Partial<Omit<EmailSettings, "saved" | "provider" | "hasBrevoApiKey" | "hasSmtpPassword" | "emailOn" | "configured">> {
  provider: EmailSettings["provider"];
  brevoApiKey?: string;
  smtpPassword?: string;
}

export interface NotificationConfig {
  types: NotificationType[];
  recipientGroups: { code: RecipientGroup; name: string; description: string }[];
  /** false: notifications are in-app only (KANVAS_LMS_EMAIL_NOTIFICATIONS) - no e-mail channel, texts or status */
  emailNotifications: boolean;
  /** false: e-mails are recorded as skipped until a mail account is connected on the server */
  emailConfigured: boolean;
  maxReminders: number;
  maxReminderDays: number;
}
export type NotificationTypeUpdate = Partial<
  Pick<NotificationType, "isEnabled" | "emailEnabled" | "inappEnabled" | "recipientGroups" | "reminderDays" | "subject" | "bodyHtml" | "inappTitle" | "inappBody">
>;
export interface NotificationPreview {
  subject: string;
  html: string;
  inappTitle: string;
  inappBody: string;
}
export interface NotificationTestResult {
  inApp: boolean;
  emailStatus: string;
  emailError?: string | null;
  toAddr?: string | null;
}

export type AnnouncementAudienceType = "all" | "roles" | "course" | "people";
export type AnnouncementPriority = "normal" | "important";
/** What an announcement was narrowed to (only the lists its audience type uses are filled). */
export interface AnnouncementAudience {
  roles: string[];
  departments: string[];
  locations: string[];
  userIds: number[];
}
export interface Announcement {
  id: number;
  audienceType: AnnouncementAudienceType;
  /** the audience as the list shows it: "Everyone", "Manager, HR · Pune", "Fire Safety · Batch A", "Lina, Liam" */
  audienceLabel: string;
  audience: AnnouncementAudience;
  priority: AnnouncementPriority;
  /** only for a course announcement */
  courseId?: number | null;
  courseName?: string | null;
  batchId?: string | null;
  batchName?: string | null;
  title: string;
  message: string;
  recipientCount: number;
  isActive: boolean;
  postedByName?: string | null;
  createdAt: string;
}
/** Who an announcement is for. `all` and `roles` can be narrowed by departments and locations. */
export interface AudienceInput {
  audienceType: AnnouncementAudienceType;
  courseId?: number;
  batchId?: string | null;
  roles?: string[];
  departments?: string[];
  locations?: string[];
  userIds?: number[];
}
export interface AnnouncementInput extends AudienceInput {
  priority: AnnouncementPriority;
  title: string;
  message: string;
}
/** What posting to an audience would do right now. */
export interface AudiencePreview {
  count: number;
  label: string;
  /** the first few names */
  sample: string[];
  inApp: boolean;
  /** e-mail is on for this type and a mail account is connected */
  email: boolean;
  /** false: the announcement type is switched off in the notification settings */
  enabled: boolean;
}
export interface AudienceOptions {
  everyone: number;
  roles: { code: string; name: string; count: number }[];
  departments: { name: string; count: number }[];
  locations: { name: string; count: number }[];
}
export interface AudiencePerson {
  id: number;
  name: string;
  email?: string | null;
  department?: string | null;
  roleName?: string | null;
}

/** A course's catalog details: what the Course Catalog searches, filters and sorts by (set on the course form). */
export interface CourseCatalogDetails {
  instructorName?: string | null;
  keywords?: string[];
  /** the bands and grades the course is meant for (names, derived from audienceCells; read only) */
  bands?: string[];
  grades?: string[];
  /** who the course is for: null = Tech and Support; the ticked chart boxes ("bandId:gradeId"), [] = everyone */
  audienceOrg?: string | null;
  audienceCells?: string[];
  /** one of AuthoringOptions.deliveryModes */
  deliveryMode?: string | null;
  language?: string | null;
  /** false: closed for enrollment (no new batch can be scheduled) */
  enrollmentOpen?: boolean;
  /** when the course was first published (ISO, UTC); null for older courses */
  publishedAt?: string | null;
}

export interface Course extends CourseCatalogDetails {
  id: number;
  code: string;
  name: string;
  category: string;
  level?: string;
  description?: string;
  durationHours: number;
  passScore: number;
  hasScorm: boolean;
  moduleCount: number;
  coverImageUrl?: string | null;
}

// ---- Course Catalog (GET /lms/courses/search) ----
export type CourseSort = "title" | "published" | "rating" | "popularity";
export interface CourseSearchQuery {
  q?: string;
  /** several values comma-separated; any of them matches */
  category?: string;
  level?: string;
  deliveryMode?: string;
  language?: string;
  band?: string;
  grade?: string;
  minHours?: number;
  maxHours?: number;
  availability?: "open" | "closed";
  sort?: CourseSort;
  order?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}
export interface CourseSearchItem extends CourseCatalogDetails {
  id: number;
  code: string;
  name: string;
  category: string;
  level?: string | null;
  description: string;
  durationHours?: number | null;
  coverImageUrl?: string | null;
  moduleCount: number;
  /** average overall rating from 1 (very poor) to 5 (excellent), one decimal; null when nobody rated it */
  rating: number | null;
  ratingCount: number;
  /** learners of the organisation who are or were enrolled (popularity) */
  learnerCount: number;
  /** the signed-in user's enrolment in the course (opens it in My Learning); null when not enrolled */
  myEnrollmentId: number | null;
  myEnrollmentStatus?: "enrolled" | "in_progress" | "completed" | null;
  /** the user's latest request for the course (cancelled ones left out) */
  myRequestId?: number | null;
  myRequestStatus?: RequestStatus | null;
  myRequestReason?: string | null;
  /** only for someone who schedules batches (batch.manage); null or absent for everyone else */
  batchCount?: number | null;
  completedCount?: number | null;
  waitingRequestCount?: number | null;
  isTenantCreation: boolean;
}

export type RequestStatus = "waiting_manager" | "waiting_batch" | "scheduled" | "rejected" | "cancelled";

/** A request to be enrolled, on the Course Requests page. */
export interface EnrollmentRequest {
  id: number;
  userId: number;
  employeeName: string;
  employeeCode?: string | null;
  department?: string | null;
  designation?: string | null;
  band?: string | null;
  grade?: string | null;
  /** null: the course is not aimed at any band or grade */
  matchesCourse?: boolean | null;
  courseId: number;
  courseCode: string;
  courseName: string;
  status: RequestStatus;
  note?: string | null;
  rejectionReason?: string | null;
  managerName?: string | null;
  requestedAt: string;
  decidedAt?: string | null;
  canApprove: boolean;
  canReject: boolean;
}

export interface EnrollmentRequestPage extends Paged<EnrollmentRequest> {
  counts: Record<RequestStatus, number>;
}

export interface CourseSearchOptions {
  categories: string[];
  levels: string[];
  deliveryModes: string[];
  languages: string[];
  bands: string[];
  grades: string[];
  audienceOrg?: string | null;
  audienceCells?: string[];
  maxDurationHours: number | null;
}
export interface CourseDetail extends Course {
  /** LMS Content list only; only an approved course can be Active (absent: approved) */
  approvalStatus?: CourseApprovalStatus;
  rejectionReason?: string | null;
  /** false when the course has no final-assessment questions (then no assessment is shown) */
  hasFinalAssessment?: boolean;
  /** quiz questions of the course (LMS Content list only); 0 when it has none, so no question or pass-score tile */
  quizQuestionCount?: number;
  /** true when the tenant created the course (editable here); false when it was assigned from the platform (preview only) */
  isTenantCreation: boolean;
  status: "Active" | "Inactive";
  /** the course SETTING "all" / a number / blank; prefills the form's "Quiz question count" */
  quizQuestionsPerAttempt?: string | null;
  certValidMonths?: number | null;
  completionMessage?: string | null;
  modules: {
    id: number;
    order: number;
    title: string;
    type: string;
    status: "Active" | "Inactive";
    duration?: string | number | null;
    hasScorm?: boolean;
    scormPackageId?: string | null;
    /** admin-authored HTML and media path, sent by the LMS Content endpoint for the read-only preview */
    content?: string;
    mediaUrl?: string | null;
  }[];
  learningOutcomes?: string[];
  /**
   * The certificate the course shows and issues: the course's own (`courseCertificateId`) when `isTenantCreation` is true, the
   * organisation's (`tenantCertificateId`) when the platform made the course. Both are a certificateId, which every version of a
   * template shares (a rename or an edit never changes it); `certificateIdOf` picks the right one.
   */
  courseCertificateId?: string | null;
  tenantCertificateId?: string | null;
  /** the name of the organisation's certificate (its own template list holds only its own templates); none for the default */
  tenantCertificateName?: string | null;
  /** only the create / edit response sends this (the course's own certificate, same value as courseCertificateId) */
  certificateId?: string | null;
}

/** A quiz question WITH its correct answer; only the LMS Content preview receives this. */
export interface ContentQuizQuestion {
  id: number;
  type: string;
  category: string;
  text: string;
  options: string[];
  correctIndex: number;
  /** Every correct option; more than one only for a "multi choice" question. */
  correctIndices: number[];
  marks: number;
  explanation?: string;
  /** null = final assessment */
  moduleId: number | null;
}

export type BatchStatus = "pending_approval" | "scheduled" | "rejected";
export interface Batch {
  batchId: string;
  courseId: number;
  courseName: string;
  name: string;
  startDate: string;
  endDate: string;
  dueDate?: string | null;
  status: BatchStatus;
  /** why a rejected batch was rejected (set only for status "rejected") */
  rejectionReason?: string | null;
  memberCount: number;
  completedCount: number;
}
/** A row of GET /lms/batch-approvals: a batch that went through approval, with who asked for it and who decided it. */
export type CourseApprovalStatus = "draft" | "pending" | "approved" | "rejected";

/** A course that needed approval: who asked for it and who decided it. */
export interface CourseApproval {
  courseId: number;
  code: string;
  name: string;
  category: string;
  status: Exclude<CourseApprovalStatus, "draft">;
  rejectionReason?: string | null;
  moduleCount: number;
  questionCount: number;
  requestedAt: string;
  requestedBy?: string | null;
  decidedAt?: string | null;
  decidedBy?: string | null;
}

export interface CourseApprovalPage extends Paged<CourseApproval> {
  counts: Record<CourseApproval["status"], number>;
}

export interface BatchApproval extends Batch {
  requestedAt: string;
  requestedBy?: string | null;
  /** the decision's date and person: also set for a rejected batch, empty while it is pending */
  approvedAt?: string | null;
  approvedBy?: string | null;
}
/** GET /lms/batches/summary. The approval counts cover only the batches created with approval required. */
export interface BatchSummary {
  totalBatches: number;
  totalScheduled: number;
  totalLearners: number;
  /** percent, one decimal */
  completionRate: number;
  totalApprovals: number;
  totalPending: number;
  totalApproved: number;
  totalRejected: number;
}
/** GET /lms/enrollments/summary */
export interface EnrollmentSummary {
  totalEnrollments: number;
  /** not started yet */
  totalEnrolled: number;
  totalInProgress: number;
  totalCompleted: number;
}
export interface BatchDetail extends Batch {
  members: {
    userId: number;
    name: string;
    employeeCode?: string | null;
    department?: string;
    location?: string;
    enrollmentStatus?: string;
  }[];
}
export interface BatchInput {
  courseId: number;
  name: string;
  startDate: string;
  endDate: string;
  dueDate?: string;
  /** explicit learners; omit to let the server resolve them from location/department */
  userIds?: number[];
  location?: string;
  department?: string;
  org?: string;
  band?: string;
  grade?: string;
  excludeUserIds?: number[];
}
export interface BatchCreated {
  batchId: string;
  addedCount: number;
  skippedCount: number;
}
/** Several courses at once: one batch for each, all with the same name, dates and learners. */
export type BatchesInput = Omit<BatchInput, "courseId"> & { courseIds: number[] };
export interface BatchesCreated {
  batches: (BatchCreated & { courseId: number; courseName: string })[];
  addedCount: number;
  skippedCount: number;
  /** courses that got no batch: nobody was left to add */
  skippedCourses: string[];
}

export type EnrollmentStatus = "enrolled" | "in_progress" | "completed";
export interface Enrollment {
  id: number;
  courseId: number;
  courseName: string;
  userId?: number;
  employeeName?: string;
  batchId?: string | null;
  status: EnrollmentStatus;
  progressPct: number;
  isExpired?: boolean;
  /** completed, and the batch end date has not passed: the course can be opened again to read */
  canReview?: boolean;
  endDate?: string | null;
  dueDate?: string | null;
  certificateId?: number | null;
  /** the course has a pass score (> 0): a failed SCORM quiz then does not block Complete; false: the SCORM quiz decides */
  assessmentRequired?: boolean;
}

export interface CompletionRow {
  enrollmentId: number;
  employeeName: string;
  email?: string | null;
  employeeCode?: string | null;
  department?: string | null;
  /** from the designation's place on the bands and grades chart; null when it is not on it */
  org?: string | null;
  band?: string | null;
  grade?: string | null;
  courseName: string;
  category?: string | null;
  batchName?: string | null;
  status: string;
  /** "Pass (1 attempt)", "Failed (3 attempts)", "In Progress" or "Enrolled" */
  statusLabel: string;
  /** how many attempts the learner made at the final assessment (reports still show it) */
  attemptCount: number;
  progressPct: number;
  score?: number | null;
  hasScoreReport: boolean;
  enrolledAt: string;
  completedAt?: string | null;
  certificateId?: number | null;
  certificateNumber?: string | null;
}
/** An issued certificate and its template's design, for the on-screen preview. */
export interface CertificateDetail {
  number: string;
  learnerName: string;
  courseName: string;
  score?: number | null;
  issuedAt: string;
  validUntil?: string | null;
  /** the template's picture URL, the company default logo's file name, or plain text; empty = the built-in Sagarsoft logo */
  logo?: string | null;
  backgroundImage?: string | null;
  colors: string[];
  titleText: string;
  introText: string;
  showPassScore: boolean;
  signers: { title: string; name: string; image?: string | null }[];
  /** the template's design; older certificates (or an older server) have none: classic */
  layout?: 'classic' | 'modern' | 'elegant' | 'corporate' | 'minimal' | 'sidebar';
  /** the tenant's application logo (a path on the API host), top-right as on the PDF */
  tenantLogoUrl?: string | null;
}
export interface CompletionSummary {
  total: number;
  completed: number;
  inProgress: number;
  enrolled: number;
  completionRate: number;
  certificatesIssued: number;
  overdue: number;
}
export interface CompletionFilterOptions {
  /** the job titles on the bands and grades chart, and the bands and grades in chart order */
  titles: { name: string; org: string; band: string; grade: string }[];
  bands: string[];
  grades: string[];
  departments: string[];
  courses: { id: number; name: string }[];
  batches: { batchId: string; name: string; courseId: number }[];
}
export type CompletionPage = Paged<CompletionRow> & { summary: CompletionSummary };

/** Employee Training History: whose record to list. "inactive" = former employees, whose history is kept. */
export type EmployeeState = 'active' | 'inactive' | 'all';
/** One employee in the Employee Training History list, with the totals of their trainings in the period. */
export interface EmployeeHistoryRow {
  userId: number;
  employeeCode?: string | null;
  name: string;
  email?: string | null;
  department?: string | null;
  location?: string | null;
  designation?: string | null;
  isActive: boolean;
  trainings: number;
  completed: number;
  inProgress: number;
  completionRate: number;
  /** hours of the completed courses */
  trainingHours: number;
  certificates: number;
  lastCompletedAt?: string | null;
}
/** The list's cards: over every employee the filters match, not only the page. */
export interface EmployeeHistorySummary {
  employees: number;
  withTraining: number;
  trainings: number;
  completed: number;
  trainingHours: number;
  certificates: number;
}
export type EmployeeHistoryPage = Paged<EmployeeHistoryRow> & { summary: EmployeeHistorySummary };
export interface EmployeeHistoryFilters {
  locations: string[];
  departments: string[];
}
export interface EmployeeProfile {
  userId: number;
  employeeCode?: string | null;
  name: string;
  email?: string | null;
  mobileNumber?: string | null;
  department?: string | null;
  location?: string | null;
  designation?: string | null;
  role?: string | null;
  reportingTo?: string | null;
  isActive: boolean;
  joinedAt?: string | null;
  lastLogin?: string | null;
}
/** One course the employee was enrolled in, with its outcome. */
export interface EmployeeTraining {
  enrollmentId: number;
  courseId: number;
  courseCode?: string | null;
  courseName: string;
  category?: string | null;
  batchName?: string | null;
  status: string;
  /** "Pass (1 attempt)", "Failed (3 attempts)", "In Progress" or "Enrolled" */
  statusLabel: string;
  progressPct: number;
  score?: number | null;
  attemptCount: number;
  hasScoreReport: boolean;
  trainingHours?: number | null;
  enrolledAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  dueDate?: string | null;
  isOverdue: boolean;
  certificateId?: number | null;
  certificateNumber?: string | null;
  certificateIssuedAt?: string | null;
  certificateValidUntil?: string | null;
  certificateExpired: boolean;
}
/** A published policy that applies to the employee, and when they read and acknowledged it. */
export interface EmployeePolicy {
  policyNumber: string;
  policyName: string;
  category?: string | null;
  isMandatory: boolean;
  versionNumber: string;
  effectiveDate?: string | null;
  viewedAt?: string | null;
  acknowledgedAt?: string | null;
}
export interface EmployeeRecordSummary {
  trainings: number;
  completed: number;
  inProgress: number;
  notStarted: number;
  overdue: number;
  completionRate: number;
  trainingHours: number;
  averageScore?: number | null;
  certificates: number;
  validCertificates: number;
  policies: number;
  policiesAcknowledged: number;
}
/** One employee's complete learning record. `policies` is null while the organisation has no Policy Documents. */
export interface EmployeeRecord {
  employee: EmployeeProfile;
  summary: EmployeeRecordSummary;
  trainings: EmployeeTraining[];
  policies?: EmployeePolicy[] | null;
}

export interface GroupTrainingRow {
  location: string;
  employees: number;
  elearningSessions: number;
  participants: number;
  totalTrainingHours: number;
  male: number;
  female: number;
  pendingParticipants: number;
}
export type GroupTrainingReport = Paged<GroupTrainingRow> & { totals: GroupTrainingRow };
export interface CategoryRow {
  category: string;
  elearningSessions: number;
  participants: number;
  totalHours: number;
  hoursPerEmployee: number;
  pendingParticipants: number;
}
export type CategoryReport = Paged<CategoryRow> & { totals: CategoryRow };

export type ParticipationDim = 'category' | 'department' | 'location';
export type ParticipationView = 'completed' | 'pending';
export interface ParticipationRow {
  enrollmentId: number;
  employeeCode?: string | null;
  employeeName: string;
  email?: string | null;
  location?: string | null;
  department?: string | null;
  courseName: string;
  category: string;
  status: string;
  progressPct: number;
  completedAt?: string | null;
  daysPending?: number | null;
}
export type ParticipationPage = Paged<ParticipationRow> & { keys: string[]; pendingEmployees: number };

export interface FeedbackStatement {
  key: string;
  text: string;
  avg: number | null;
  count: number;
  /** rating value ("5".."1") -> number of responses */
  dist: Record<string, number>;
}
export interface FeedbackReport {
  courseId: number | null;
  courseName: string;
  /** every course that has feedback, for the picker */
  courses: { id: number; name: string; responses: number }[];
  responseCount: number;
  completedCount: number;
  responseRate: number;
  scale: { value: number; label: string }[];
  statements: FeedbackStatement[];
  trainerAvg: number | null;
  contentAvg: number | null;
  overallAvg: number | null;
  combinedAvg: number | null;
  overallDist: Record<string, number>;
  overallRatings: { code: string; label: string }[];
  comments: {
    employeeName: string;
    department?: string | null;
    location?: string | null;
    overallRating: string;
    submittedAt?: string | null;
    text: string;
  }[];
}

export interface ScoreReport {
  enrollmentId: number;
  employeeName: string;
  email?: string | null;
  courseName: string;
  passScore: number;
  attempts: {
    attemptNo: number;
    scoredMarks: number;
    totalMarks: number;
    scorePct: number;
    passed: boolean;
    submittedAt?: string | null;
    questions: {
      text: string;
      marks: number;
      isCorrect: boolean;
      explanation?: string | null;
      options: { text: string; isCorrect: boolean; selected: boolean }[];
    }[];
  }[];
}

export interface MyLearningItem {
  enrollmentId: number;
  courseId: number;
  courseName: string;
  coverImageUrl?: string | null;
  category?: string;
  batchName?: string;
  startDate?: string;
  endDate?: string;
  dueDate?: string;
  /** when the employee was enrolled */
  assignedAt?: string | null;
  completedAt?: string | null;
  status: EnrollmentStatus;
  progressPct: number;
  isExpired: boolean;
  /** completed, and the batch end date has not passed: the course can be opened again to read */
  canReview?: boolean;
  certificateId?: number | null;
  certificateNumber?: string | null;
  feedbackSubmitted: boolean;
}
export interface MyLearning {
  stats: {
    /** every assigned course: notStarted + inProgress + completed + expired */
    total: number;
    notStarted: number;
    completed: number;
    inProgress: number;
    expired: number;
    completionPct: number;
    hoursCompleted: number;
  };
  items: MyLearningItem[];
}
export interface LaunchResponse {
  playerUrl: string;
  expiresIn: number;
}
export interface ProgressData {
  status?: EnrollmentStatus;
  progressPct?: number;
  lessonStatus?: string;
  lessonLocation?: string;
  totalTime?: string;
  scoreRaw?: number | null;
  courseModules?: CourseModuleProgress[];
  resumeModuleId?: number | null;
}
export type ModuleStatus = "not_started" | "in_progress" | "completed";
export interface CourseModuleProgress {
  moduleId: number;
  order: number;
  title: string;
  type: string;
  status: ModuleStatus;
  videoPositionSeconds: number | null;
  completedAt: string | null;
  /** SCORM modules only: the quiz result recorded by the content (scormPassed is null when there is no verdict yet) */
  scormScore?: number | null;
  scormPassScore?: number | null;
  scormPassed?: boolean | null;
}
export interface ModuleProgressResult {
  moduleId: number;
  status: "in_progress" | "completed";
  videoPositionSeconds: number | null;
  completedAt: string | null;
  enrollment: { status: EnrollmentStatus; progressPct: number };
  nextModuleId: number | null;
  allModulesCompleted: boolean;
}
export interface ModuleContent {
  id: number;
  order: number;
  title: string;
  type: string;
  duration: string | null;
  content: string;
  mediaUrl: string | null;
  hasScorm: boolean;
  status: ModuleStatus;
  videoPositionSeconds: number | null;
}
export interface QuizQuestion {
  id: number;
  text: string;
  multiple?: boolean;
  options: string[];
  /** shown as a "N mark(s)" badge when the server sends it */
  marks?: number;
  /** only in the preview of a learner who has already passed: the correct option indexes */
  correctIndices?: number[];
  /** only in that preview: why the answer is right, when the course author wrote one */
  explanation?: string | null;
}
export interface Quiz {
  /** true: the learner has already passed, so `questions` is a read-only preview with the correct answers */
  passed?: boolean;
  passScore?: number;
  /** shown as a duration chip when the server sends it (informational: nothing is enforced client-side) */
  durationMinutes?: number | null;
  questions: QuizQuestion[];
}
export interface QuizResult {
  scorePct: number;
  /** marks scored / available, and the pass mark, for the "Not passed" result */
  scoredMarks: number;
  totalMarks: number;
  passScore: number;
  passed: boolean;
  certificateId?: number | null;
}
export interface FeedbackInput {
  ratings: Record<string, number>;
  overallRating: "excellent" | "good" | "average" | "poor" | "very_poor";
  improvementText?: string;
}

// ---- Tenant course authoring (LMS Content) ----
export interface AuthoringOptions {
  categoryTypes: string[];
  /** the certificate templates a tenant course can use, by certificateId: this tenant's own active ones */
  certificateTemplateOptions?: { id: number; certificateId: string; name: string; isDefault?: boolean }[];
  /** the fixed difficulty levels and delivery modes */
  levels?: string[];
  deliveryModes?: string[];
  /** suggestions: what the organisation's courses already use (any other value may be typed) */
  languageOptions?: string[];
  keywordOptions?: string[];
}

/** Same body as the platform course form; only these fields are sent. */
export interface TenantCourseInput {
  name: string;
  category: string;
  code?: string;
  /** difficulty level; null: cleared */
  level?: string | null;
  description?: string;
  learningOutcomes?: string[];
  passScore?: number;
  /** null: cleared (no duration) */
  durationHours?: number | null;
  quizQuestionCount?: string;
  /** null: cleared (the certificate never expires) */
  certValidMonths?: number | null;
  completionMessage?: string;
  coverImage?: string;
  /** a template's certificateId; none = the default certificate */
  certificateId?: string;
  /** catalog details; null clears the texts and [] a list */
  instructorName?: string | null;
  keywords?: string[];
  deliveryMode?: string | null;
  language?: string | null;
  enrollmentOpen?: boolean;
}
/** PUT body: partial, no `code`. status + reason is the deactivate / re-activate switch. */
export type TenantCourseUpdate = Partial<Omit<TenantCourseInput, "code">> & {
  status?: "Active" | "Inactive";
  reason?: string;
};
/**
 * Response of createCourse / updateCourse. Not the shape of a list item (no moduleCount, modules or real question
 * count): refetch the lists after a write instead of merging this into them.
 */
export interface TenantCourse extends Omit<TenantCourseInput, "quizQuestionCount" | "certificateId"> {
  id: number;
  code: string;
  quizQuestionsPerAttempt?: string | null;
  certificateId?: string | null;
  status: string;
  /** "draft": saved, not yet sent for approval */
  approvalStatus?: CourseApprovalStatus;
  isTenantCreation: boolean;
  tenantCreatorId: number;
}

export type ModuleType = "text" | "image" | "video" | "document" | "hybrid" | "scorm";
export interface TenantModuleInput {
  order: number;
  title: string;
  type: ModuleType;
  duration?: string;
  content?: string;
  media?: string;
  scormPackage?: string;
}
/** null on `media` / `duration` clears them; null on title / type / order / content / status is ignored by the server. */
export type TenantModuleUpdate = Partial<Omit<TenantModuleInput, "media" | "duration">> & {
  status?: "Active" | "Inactive";
  removeScorm?: boolean;
  media?: string | null;
  duration?: string | null;
};
export interface TenantModule extends TenantModuleInput {
  id: number;
  courseId: number;
  status: string;
  launchFile?: string;
  scormTitle?: string;
  scormVersion?: string;
}
export interface ScormUpload {
  packageId: string;
  title: string;
  version: string;
  launchFile: string;
  modules: { id: string; title: string; href: string }[];
  sizeBytes: number;
  fileCount: number;
}

export type QuizType = "single choice" | "true false" | "multi choice";
export interface TenantQuizInput {
  moduleId?: number | null;
  type: QuizType;
  category: string;
  text: string;
  options: string[];
  correctIndex: number;
  correctIndices?: number[];
  marks: number;
  explanation?: string;
}
export interface TenantQuizQuestion extends TenantQuizInput {
  id: number;
  courseId: number;
  course: string;
  module: string | null;
  correctIndices: number[];
}

// ---- Certificate templates (Admin Panel > Certificate) ----
/** One of a template's two signature slots. */
export interface SignatureSlot {
  enabled: boolean;
  /** the designation, e.g. "HR Department" */
  title: string;
  name: string;
  /** the uploaded signature's URL */
  image?: string | null;
}

export type CertificateLayout = "classic" | "modern" | "elegant" | "corporate" | "minimal" | "sidebar";

/** A template as GET /lms/certificate-templates lists it: Kanvas's (use or start from) or the tenant's own (edit). */
export interface TenantCertificateTemplate {
  /** this version's id: a certificate issued under it keeps pointing at it; it changes with every saved edit */
  id: number;
  /** shared by every version of the template; it stays the same through edits. A course holds it and an edit is addressed by it. */
  certificateId: string;
  /** 1 for a new template, +1 with every saved edit */
  version: number;
  name: string;
  /**
   * "Company Default" (the Kanvas default logo) or an uploaded logo's URL. Every picture of a template is given as its
   * URL (/certificate-templates/<certificateId>/images/<file>) and is sent back unchanged when the template is saved.
   */
  logo: string;
  backgroundImage: string | null;
  /** primary, accent, page */
  colors: string[];
  /** the enabled slots' titles */
  signatures: string[];
  status: "Active" | "Inactive";
  titleText: string;
  introText: string;
  showPassScore: boolean;
  signatureDetails: SignatureSlot[];
  layout: CertificateLayout;
  /** the top-right logo; null: the tenant's own LMS logo */
  tenantLogo: string | null;
  owner: "kanvas" | "tenant";
  /** the tenant's courses that issue it */
  usedBy: string[];
  /** true: the template the course forms pre-select. Set in the database; read only. */
  isDefault?: boolean;
}

/** POST /lms/certificate-templates body; PUT /lms/certificate-templates/{certificateId} takes the same fields (the name too), plus `reason` when deactivating. */
export type CertificateTemplateInput = Omit<TenantCertificateTemplate, "id" | "certificateId" | "version" | "owner" | "usedBy" | "isDefault">;
export type CertificateTemplateUpdate = Partial<CertificateTemplateInput> & { reason?: string };

// ---- calendar (/lms/calendar) ----
/** course_deadline is never stored: it is a batch's due date (else its end date), shown read-only. */
export type CalendarEventType = "training_session" | "live_class" | "examination" | "assignment_deadline" | "course_deadline";
export type CalendarEventStatus = "scheduled" | "cancelled";

/** One calendar entry: an event (source `event`), or a batch's completion deadline (source `batch`: all-day, on `date`). */
export interface CalendarEvent {
  /** unique in a listing: "event-<id>" or "batch-<batchId>" */
  key: string;
  source: "event" | "batch";
  id?: number | null;
  eventType: CalendarEventType;
  title: string;
  description?: string | null;
  location?: string | null;
  meetingUrl?: string | null;
  courseId: number;
  courseName: string;
  batchId?: string | null;
  batchName?: string | null;
  allDay: boolean;
  /** timed entries: ISO UTC */
  startsAt?: string | null;
  /** null for a deadline (a moment) */
  endsAt?: string | null;
  /** all-day entries: YYYY-MM-DD, the same day in every time zone */
  date?: string | null;
  status: CalendarEventStatus;
  rescheduleCount: number;
  previousStartsAt?: string | null;
  cancelReason?: string | null;
  cancelledAt?: string | null;
  /** batch deadlines in the managers' view */
  learnerCount?: number | null;
  /** the learner's own view: their course page */
  enrollmentId?: number | null;
  createdByName?: string | null;
  updatedAt?: string | null;
}

export interface CalendarEventList {
  items: CalendarEvent[];
  /** the zone the server wrote the caller's times for */
  timeZone: string;
}

/** POST /lms/calendar/events; PUT takes the same fields but the course and batch. Times are ISO with an offset. */
export interface CalendarEventInput {
  courseId: number;
  batchId?: string | null;
  eventType: Exclude<CalendarEventType, "course_deadline">;
  title: string;
  description?: string | null;
  location?: string | null;
  meetingUrl?: string | null;
  startsAt: string;
  endsAt?: string | null;
}
export type CalendarEventUpdate = Omit<CalendarEventInput, "courseId" | "batchId">;

export interface CalendarEventSaved {
  event: CalendarEvent;
  /** people told about it (0 when the notification type is switched off) */
  notified: number;
}
