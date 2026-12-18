import type { RouteKey } from "../paths";
import type {
  Batch,
  BatchDetail,
  CompletionRow,
  Course,
  CourseDetail,
  EmailSettings,
  LmsSettings,
  LmsUser,
  Me,
  MyLearningItem,
  NotificationLogItem,
  Privilege,
  Role,
  TenantQuizQuestion,
  Announcement,
  CalendarEvent,
  InboxItem,
  NotificationType,
} from "../types";

/**
 * Contract-shaped fake data, enabled with VITE_USE_MOCK=true. Only the transport is swapped (see client.ts);
 * paths are matched against the same path templates the real api modules use.
 */
interface MockInit {
  method: string;
  path: string;
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  form?: FormData;
  blob?: boolean;
}
interface MockResult {
  status: number;
  data: unknown;
  blob?: Blob;
  filename?: string;
}
interface Ctx {
  params: Record<string, string>;
  query: Record<string, string>;
  body: any;
  form?: FormData;
}

const ALL_PRIVS = [
  "policy.acknowledge",
  "policy.dashboard.view",
  "policy.admin",
  "policy.approve",
  "dashboard.view",
  "user.manage",
  "role.manage",
  "settings.manage",
  "course_category.manage",
  "audit_log.view",
  "notification_template.manage",
  "notification_log.view",
  "announcement.manage",
  "calendar.manage",
  "report.completion.view",
  "report.group_training.view",
  "report.category.view",
  "report.feedback.view",
  "report.employee_history.view",
  "report.export",
  "report.reminder.send",
  "batch.manage",
  "batch.approve",
  "enrollment.manage",
  "content.view",
  "course.approve",
  "report.organization.view",
  "learning.view",
  "training_history.view",
  "calendar.view",
  "course_catalog.view",
  "enrollment.request",
  "enrollment.request.approve",
  "learning.launch",
  "progress.write_own",
  "certificate.view_own",
  "feedback.submit",
];
const LEARNER_PRIVS = [
  "policy.acknowledge",
  "dashboard.view",
  "learning.view",
  "training_history.view",
  "calendar.view",
  "course_catalog.view",
  "enrollment.request",
  "learning.launch",
  "progress.write_own",
  "certificate.view_own",
  "feedback.submit",
];

const privNames: Record<string, string> = {
  "dashboard.view": "View Dashboard",
  "learning.view": "View My Learning",
  "training_history.view": "My Training History",
  "calendar.view": "Calendar",
  "course_catalog.view": "Course Catalog",
  "enrollment.request": "Request to Enroll",
  "enrollment.request.approve": "Approve Team Requests",
  "learning.launch": "Launch Courses",
  "progress.write_own": "Save Own Course Progress",
  "certificate.view_own": "View Own Certificates",
  "feedback.submit": "Submit Course Feedback",
  "user.manage": "Manage Users",
  "role.manage": "Manage Roles and Privileges",
  "settings.manage": "Manage LMS Settings",
  "course_category.manage": "Course Lookups",
  "audit_log.view": "Audit Log",
  "notification_template.manage": "Manage Notification Templates",
  "notification_log.view": "View Notification Log",
  "announcement.manage": "Post Announcements",
  "calendar.manage": "Manage Calendar Events",
  "report.completion.view": "View Learning Progress Report",
  "report.group_training.view": "View Location-wise Training",
  "report.category.view": "View Category-wise Participation",
  "report.feedback.view": "View Training Feedback Report",
  "report.employee_history.view": "View Employee Training History",
  "report.export": "Export Reports",
  "report.reminder.send": "Send Training Reminders",
  "batch.manage": "Manage Batches",
  "batch.approve": "Approve or Reject Batches",
  "enrollment.manage": "Manage Enrollments",
  "content.view": "View LMS Content",
  "course.approve": "Approve or Reject Courses",
  "report.organization.view": "Organisation-wide Reports",
};
const moduleOf = (code: string) => {
  if (code.startsWith("dashboard")) return "dashboard";
  if (/^(learning|progress|certificate\.view_own|feedback)/.test(code)) return "self_service";
  if (code.startsWith("report")) return "reports";
  if (/^(batch|enrollment|content|course\.approve|calendar)/.test(code))
    return "learning_mgmt";
  return "administration";
};
const privileges: Privilege[] = ALL_PRIVS.map((code, i) => ({
  id: i + 1,
  code,
  name: privNames[code],
  module: moduleOf(code),
}));

const LND_PRIVS = ALL_PRIVS.filter(
  (c) => !/^(user|role|settings|notification|batch\.approve)/.test(c),
);
const defaults: Record<string, string[]> = {
  super_admin: ALL_PRIVS,
  admin: ALL_PRIVS,
  l_and_d: LND_PRIVS,
  hr: ALL_PRIVS,
  manager: LEARNER_PRIVS,
  employee: LEARNER_PRIVS,
};
const ROLE_LABELS: Record<string, string> = {
  super_admin: "Super Admin", admin: "Admin", l_and_d: "L&D", hr: "HR", manager: "Manager", employee: "Employee",
};
const roles: Role[] = (["employee", "admin", "hr", "manager", "super_admin", "l_and_d"] as const).map(
  (code, i) => ({
    id: i + 1,
    code,
    name: ROLE_LABELS[code],
    privileges: [...defaults[code]],
  }),
);

const tenant = {
  id: 1,
  code: "acme",
  name: "Acme Industries",
  timeZone: "Asia/Kolkata",
};

/** An empty page of any list. */
const emptyPage = () => ({ items: [], total: 0, page: 1, pageSize: 15 });
let sessionUser: Me | null = null;
let tokenSeq = 0;

const users: LmsUser[] = Array.from({ length: 48 }, (_, i) => {
  const [firstName, lastName] = [
    ["Asha", "Rao"],
    ["Vikram", "Shah"],
    ["Meera", "Iyer"],
    ["Kiran", "Patel"],
    ["Neha", "Gupta"],
    ["Rohit", "Das"],
  ][i % 6];
  const last = lastName + (i >= 6 ? ` ${i}` : "");
  return {
  id: i + 1,
  employeeCode: `E${String(1000 + i)}`,
  name: `${firstName} ${last}`,
  firstName,
  lastName: last,
  email: `user${i}@acme.test`,
  roleCode:
    i === 0 ? "admin" : i === 1 ? "hr" : i % 7 === 0 ? "manager" : "employee",
  department: ["Operations", "Finance", "HR", "Sales"][i % 4],
  location: ["Pune", "Mumbai", "Chennai"][i % 3],
  designation: "Associate",
  gender: i % 2 ? "female" : "male",
  managerUserId: i >= 2 ? (i % 3 === 0 ? 1 : 2) : null, // everyone but the admin and HR reports to one of them
  isActive: i % 11 !== 10,
  };
});
/** A user as the API returns it: with the name of whoever they report to. */
const nameOf = (id?: number | null) => users.find((m) => m.id === id)?.name ?? null;
const withManager = (u: LmsUser) => ({ ...u, managerName: nameOf(u.managerUserId), l2ManagerName: nameOf(u.l2ManagerUserId) });

/** Roles a user may report to; the API refuses any other person as "Reporting to" (422). */
const REPORTING_ROLES: readonly string[] = ["admin", "hr", "manager"];
const badManager = (id: unknown) => {
  if (id === undefined || id === null) return null;
  const m = users.find((u) => u.id === id && u.isActive);
  if (!m) return fail(404, "Manager not found");
  return REPORTING_ROLES.includes(m.roleCode) ? null : fail(422, "Reporting to must be an admin, HR or manager");
};

const mod = (id: number, order: number, title: string, type: string, status: "Active" | "Inactive" = "Active") => ({ id, order, title, type, status });
const courses: CourseDetail[] = [
  {
    id: 1,
    code: "SAF-101",
    instructorName: "Priya Sharma",
    keywords: ["fire", "evacuation"],
    bands: ["B1", "B2"],
    grades: ["G3"],
    deliveryMode: "Self-paced",
    language: "English",
    enrollmentOpen: true,
    publishedAt: "2026-11-01T00:00:00Z",
    name: "Workplace Safety",
    category: "Safety",
    level: "Beginner",
    description: "Core safety practices.",
    quizQuestionCount: 12,
    durationHours: 2,
    passScore: 70,
    hasScorm: true,
    moduleCount: 3,
    isTenantCreation: true,
    courseCertificateId: "00000000-0000-4000-8000-0000000000c1",
    tenantCertificateId: "00000000-0000-4000-8000-0000000000a1",
    tenantCertificateName: "Workplace Safety Award",
    status: "Active",
    modules: [mod(1, 1, "Introduction", "scorm"), mod(2, 2, "Fire safety", "scorm"), mod(3, 3, "First aid", "scorm")],
  },
  {
    id: 2,
    code: "POSH-1",
    name: "POSH Awareness",
    category: "Compliance",
    level: "Beginner",
    description: "Prevention of sexual harassment.",
    quizQuestionCount: 0,
    durationHours: 1.5,
    passScore: 80,
    hasScorm: true,
    moduleCount: 2,
    isTenantCreation: true,
    courseCertificateId: "00000000-0000-4000-8000-0000000000c1",
    tenantCertificateId: "00000000-0000-4000-8000-000000000001",
    tenantCertificateName: null,
    status: "Active",
    modules: [mod(4, 1, "Policy", "scorm"), mod(5, 2, "Case studies", "scorm")],
  },
  {
    id: 3,
    code: "INF-210",
    instructorName: "Ravi Kumar",
    keywords: ["phishing", "passwords"],
    bands: ["B10"],
    grades: ["G5", "G6"],
    deliveryMode: "Instructor-led",
    language: "Hindi",
    enrollmentOpen: false,
    publishedAt: "2026-11-20T00:00:00Z",
    name: "Information Security",
    category: "IT",
    level: "Intermediate",
    description: "Phishing, passwords, data handling.",
    quizQuestionCount: 5,
    durationHours: 3,
    passScore: 75,
    hasScorm: false,
    moduleCount: 4,
    isTenantCreation: true,
    courseCertificateId: null,
    tenantCertificateId: "00000000-0000-4000-8000-000000000001",
    tenantCertificateName: null,
    status: "Active",
    modules: [mod(6, 1, "Basics", "video"), mod(7, 2, "Phishing", "video")],
  },
  // Courses this tenant created (editable): Active with modules, Active without modules, and Inactive.
  {
    id: 4,
    code: "ACME-ONB",
    name: "Acme Onboarding",
    category: "Technical",
    description: "Welcome to Acme: who we are and how we work.",
    quizQuestionCount: 1,
    durationHours: 2,
    passScore: 60,
    hasScorm: false,
    moduleCount: 2,
    isTenantCreation: true,
    courseCertificateId: "00000000-0000-4000-8000-000000000901",
    tenantCertificateId: "00000000-0000-4000-8000-000000000001",
    tenantCertificateName: null,
    status: "Active",
    quizQuestionsPerAttempt: "all",
    certValidMonths: 24,
    completionMessage: "Welcome aboard!",
    learningOutcomes: ["Know our values", "Find your way around"],
    modules: [mod(11, 1, "Our story", "text"), mod(12, 2, "Tools we use", "text")],
  },
  {
    id: 5,
    code: "ACME-HB",
    name: "Employee Handbook",
    category: "Management",
    description: "Handbook for every role.",
    quizQuestionCount: 0,
    durationHours: 1,
    passScore: 70,
    hasScorm: false,
    moduleCount: 0,
    isTenantCreation: true,
    courseCertificateId: "00000000-0000-4000-8000-000000000902",
    tenantCertificateId: "00000000-0000-4000-8000-000000000001",
    tenantCertificateName: null,
    status: "Active",
    quizQuestionsPerAttempt: null,
    certValidMonths: null,
    completionMessage: null,
    modules: [],
  },
  {
    id: 6,
    code: "ACME-OLD",
    name: "Retired Policy Briefing",
    category: "Support",
    description: "An old briefing that is no longer used.",
    quizQuestionCount: 0,
    durationHours: 1,
    passScore: 70,
    hasScorm: false,
    moduleCount: 0,
    isTenantCreation: true,
    courseCertificateId: "00000000-0000-4000-8000-000000000901",
    tenantCertificateId: "00000000-0000-4000-8000-000000000001",
    tenantCertificateName: null,
    status: "Inactive",
    quizQuestionsPerAttempt: null,
    certValidMonths: 12,
    completionMessage: "Done.",
    modules: [mod(21, 1, "Old module", "text", "Inactive")],
  },
];

/** Questions per course (tenant-authored courses are editable; the rest only feed the content preview). */
const quizzes: Record<number, TenantQuizQuestion[]> = {
  1: [
    {
      id: 1, courseId: 1, course: "Workplace Safety", module: null, moduleId: null, type: "single choice", category: "Final Assessment",
      text: "Which colour is a safety exit sign?", options: ["Red", "Green", "Blue"], correctIndex: 1, correctIndices: [1], marks: 1,
      explanation: "Exit signs are green.",
    },
  ],
  4: [
    {
      id: 101, courseId: 4, course: "Acme Onboarding", module: "Our story", moduleId: 11, type: "true false", category: "Final Assessment",
      text: "Acme was founded in 1999.", options: ["True", "False"], correctIndex: 0, correctIndices: [0], marks: 1, explanation: "",
    },
  ],
};
let nextId = 1000;
const activeModules = (c: CourseDetail) => c.modules.filter((m) => m.status === "Active");
/** A course as the list returns it: for tenant-authored courses the counts follow the data. */
const listed = (c: CourseDetail): CourseDetail =>
  c.isTenantCreation ? { ...c, moduleCount: activeModules(c).length, quizQuestionCount: quizzes[c.id]?.length ?? 0 } : c;
const tenantCourse = (id: string | number) => courses.find((c) => c.id === Number(id) && c.isTenantCreation);
const authoringCategories = ["Technical", "Support", "Management"];

let batches: BatchDetail[] = [
  {
    batchId: "b1a1c3de-0000-4000-8000-000000000001",
    courseId: 1,
    courseName: "Workplace Safety",
    name: "Safety Q4",
    startDate: "2026-10-01",
    endDate: "2026-11-30",
    dueDate: "2026-11-15",
    status: "scheduled",
    memberCount: 3,
    completedCount: 1,
    members: users
      .slice(2, 5)
      .map((u) => ({
        userId: u.id,
        name: u.name,
        employeeCode: u.employeeCode,
        department: u.department ?? undefined,
        location: u.location ?? undefined,
        enrollmentStatus: "enrolled",
      })),
  },
  {
    batchId: "b1a1c3de-0000-4000-8000-000000000002",
    courseId: 2,
    courseName: "POSH Awareness",
    name: "POSH Pune",
    startDate: "2026-11-01",
    endDate: "2026-12-15",
    status: "pending_approval",
    memberCount: 2,
    completedCount: 0,
    members: users
      .slice(5, 7)
      .map((u) => ({
        userId: u.id,
        name: u.name,
        employeeCode: u.employeeCode,
        department: u.department ?? undefined,
        location: u.location ?? undefined,
        enrollmentStatus: "enrolled",
      })),
  },
];

let emailSettings: EmailSettings = {
  saved: false,
  provider: "smtp",
  hasBrevoApiKey: false,
  senderEmail: "",
  senderName: "",
  smtpHost: "",
  smtpPort: 587,
  smtpUsername: "",
  hasSmtpPassword: false,
  smtpFrom: "",
  smtpStarttls: true,
  emailOn: true,
  configured: false,
};
let settings: LmsSettings = {
  batchApprovalRequired: true,
  certValidMonths: 12,
};

const logs: NotificationLogItem[] = Array.from({ length: 40 }, (_, i) => ({
  id: i + 1,
  eventType: i % 2 ? "enrollment_assigned" : "course_reminder",
  recipient: `user${i}@acme.test`,
  subject: "Course notification",
  channel: i % 3 ? "email" : "in_app",
  recipientName: `User ${i}`,
  canResend: i % 4 === 2,
  status: ["sent", "sent", "failed", "skipped_no_recipient"][i % 4],
  createdAt: new Date(Date.UTC(2026, 9, 1 + (i % 28), 9)).toISOString(),
}));

// ---- in-app notifications, notification types and announcements ----
const minutesAgo = (m: number) => new Date(Date.now() - m * 60000).toISOString();
let inbox: InboxItem[] = [
  { id: 1, eventType: "course_enrolled", eventName: "Course Enrollment", title: "Enrolled in Fire Safety",
    message: "You have been enrolled in Fire Safety (Batch A). It runs from 01 Dec 2026 to 31 Dec 2026.", link: "/my-learning/11",
    isRead: false, createdAt: minutesAgo(5) },
  { id: 2, eventType: "class_upcoming", eventName: "Upcoming Class", title: "Fire Safety starts tomorrow",
    message: "Batch A starts on 01 Dec 2026 and runs until 31 Dec 2026.", link: "/my-learning/11", isRead: false, createdAt: minutesAgo(180) },
  { id: 3, eventType: "certificate_issued", eventName: "Certificate Issued", title: "Certificate issued: POSH Awareness",
    message: "Congratulations on completing POSH Awareness.", link: "/my-learning/12", isRead: true,
    readAt: minutesAgo(1400), createdAt: minutesAgo(1500) },
];
const unreadCount = () => inbox.filter((n) => !n.isRead).length;
const SAMPLE_PLACEHOLDERS = ["recipient_name", "learner_name", "company_name", "course_name"];
const notifType = (eventType: string, name: string, trigger: NotificationType["trigger"], extra: Partial<NotificationType> = {}): NotificationType => ({
  eventType, name, description: `When ${name.toLowerCase()} happens.`, trigger, isCustomized: false, isEnabled: true,
  emailEnabled: true, inappEnabled: true, recipientGroups: ["learner"], allowedRecipientGroups: ["learner", "reporting_manager"],
  supportsReminders: false, reminderDays: [], subject: `${name}: {{ course_name }}`,
  bodyHtml: "<p>Hello {{ learner_name }},</p><p>{{ course_name }}</p>", inappTitle: `${name}: {{ course_name }}`,
  inappBody: "{{ course_name }}", placeholders: SAMPLE_PLACEHOLDERS, ...extra,
});
const notificationTypes: NotificationType[] = [
  notifType("course_enrolled", "Course Enrollment", "automatic"),
  notifType("class_upcoming", "Upcoming Class", "scheduled", { supportsReminders: true, reminderDays: [3, 1] }),
  notifType("assessment_deadline", "Assessment Deadline", "scheduled", { supportsReminders: true, reminderDays: [7, 3, 1] }),
  notifType("assignment_submitted", "Assignment Submission", "automatic", { allowedRecipientGroups: ["learner", "reporting_manager", "admin", "hr"] }),
  notifType("course_announcement", "Announcement", "manual"),
  notifType("course_updated", "Course Update", "automatic", { allowedRecipientGroups: ["learner"] }),
  notifType("certificate_issued", "Certificate Issued", "automatic", { allowedRecipientGroups: ["learner", "reporting_manager", "admin", "hr"] }),
  notifType("training_reminder", "Training Reminder", "manual"),
];
const defaultTypes = JSON.parse(JSON.stringify(notificationTypes)) as NotificationType[];
let announcements: Announcement[] = [
  { id: 1, audienceType: "course", audienceLabel: "Fire Safety", audience: { roles: [], departments: [], locations: [], userIds: [] },
    priority: "normal", courseId: 1, courseName: "Fire Safety", batchId: null, batchName: null, title: "Live session moved to Friday",
    message: "The live session moves to Friday at 3 pm.", recipientCount: 24, isActive: true, postedByName: "Test User",
    createdAt: minutesAgo(60) },
  { id: 2, audienceType: "roles", audienceLabel: "Manager · Pune", audience: { roles: ["manager"], departments: [], locations: ["Pune"], userIds: [] },
    priority: "important", courseId: null, courseName: null, batchId: null, batchName: null, title: "Quarterly review calendar",
    message: "Please send your team's review dates by Friday.", recipientCount: 3, isActive: true, postedByName: "Test User",
    createdAt: minutesAgo(600) },
];
/** The active people an audience holds (the signed-in user does not announce to themselves, except to chosen people). */
const audienceMembers = (b: Record<string, any>) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const active = users.filter((u) => u.isActive !== false);
  if (b.audienceType === "people") return active.filter((u) => (b.userIds ?? []).includes(u.id));
  if (b.audienceType === "course") return active.slice(0, 24);
  return active.filter((u) => u.id !== sessionUser?.id
    && (b.audienceType !== "roles" || (b.roles ?? []).includes(u.roleCode))
    && (!(b.departments ?? []).length || b.departments.includes(u.department))
    && (!(b.locations ?? []).length || b.locations.includes(u.location)));
};
const countBy = (key: "department" | "location") => {
  const counts = new Map<string, number>();
  for (const u of users.filter((x) => x.isActive !== false)) counts.set(String(u[key]), (counts.get(String(u[key])) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([name, count]) => ({ name, count }));
};
const fillSample = (t: string) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k) => `[${k}]`);

const learning: MyLearningItem[] = [
  {
    enrollmentId: 11,
    courseId: 1,
    courseName: "Workplace Safety",
    coverImageUrl: "/courses/covers/safety.png",
    category: "Safety",
    batchName: "Safety Q4",
    startDate: "2026-10-01",
    endDate: "2026-11-30",
    dueDate: "2026-11-15",
    assignedAt: "2026-10-01T09:00:00Z",
    status: "in_progress",
    progressPct: 40,
    isExpired: false,
    feedbackSubmitted: false,
  },
  {
    enrollmentId: 12,
    courseId: 2,
    courseName: "POSH Awareness",
    category: "Compliance",
    batchName: "POSH Pune",
    startDate: "2026-11-01",
    endDate: "2026-12-15",
    assignedAt: "2026-12-02T09:00:00Z",
    status: "enrolled",
    progressPct: 0,
    isExpired: false,
    feedbackSubmitted: false,
  },
  {
    enrollmentId: 13,
    courseId: 3,
    courseName: "Information Security",
    category: "IT",
    batchName: "InfoSec 2025",
    startDate: "2026-01-01",
    endDate: "2027-02-01",
    assignedAt: "2026-12-01T09:00:00Z",
    completedAt: "2026-12-07T09:00:00Z",
    status: "completed",
    progressPct: 100,
    isExpired: false,
    canReview: true,
    certificateId: 5,
    certificateNumber: "CERT-2026-0005",
    feedbackSubmitted: false,
  },
  {
    enrollmentId: 14,
    courseId: 1,
    courseName: "Workplace Safety (2025)",
    category: "Safety",
    status: "enrolled",
    progressPct: 10,
    isExpired: true,
    endDate: "2026-03-01",
    assignedAt: "2026-02-02T09:00:00Z",
    feedbackSubmitted: false,
  },
];

const completionRows: CompletionRow[] = Array.from({ length: 37 }, (_, i) => {
  const status = (["completed", "in_progress", "enrolled"] as const)[i % 3];
  const attempts = status === "completed" ? 1 : status === "in_progress" ? 3 : 0;
  return {
    enrollmentId: i + 1,
    employeeName: users[i + 2].name,
    email: `${users[i + 2].employeeCode}@example.test`.toLowerCase(),
    employeeCode: users[i + 2].employeeCode,
    department: users[i + 2].department ?? "",
        org: i % 2 ? "Support" : "Tech",
    band: `B${(i % 3) + 1}`,
    grade: `G${(i % 4) + 1}`,
    courseName: courses[i % 3].name,
    category: courses[i % 3].category,
    batchName: "Batch " + ((i % 3) + 1),
    status,
    statusLabel: status === "completed" ? (attempts ? `Pass (${attempts} attempt${attempts === 1 ? "" : "s"})` : "Completed") : attempts ? `Failed (${attempts} attempt${attempts === 1 ? "" : "s"})` : "Enrolled",
    attemptCount: attempts,
    progressPct: [100, 55, 0][i % 3],
    score: i % 3 === 0 ? 70 + (i % 30) : null,
    hasScoreReport: attempts > 0,
    enrolledAt: "2026-10-01",
    completedAt: i % 3 === 0 ? "2026-10-05" : null,
    certificateId: i % 3 === 0 ? i + 1 : null,
    certificateNumber: i % 3 === 0 ? `CERT-${i}` : null,
  };
});

/** Employee Training History: every user with totals made up from their position in the list. */
const historyRow = (u: LmsUser, i: number) => {
  const trainings = i % 5;
  const completed = Math.min(trainings, i % 3);
  return {
    userId: u.id, employeeCode: u.employeeCode, name: u.name, email: u.email, department: u.department, location: u.location,
    designation: u.designation, isActive: u.isActive, trainings, completed, inProgress: trainings - completed,
    completionRate: trainings ? Math.round((completed / trainings) * 10000) / 100 : 0, trainingHours: completed * 2,
    certificates: completed, lastCompletedAt: completed ? "2026-11-02T10:00:00Z" : null,
  };
};
function mockEmployeeHistory(q: Record<string, string>) {
  const term = (q.q ?? "").toLowerCase();
  const rows = users.map(historyRow).filter((r) =>
    (!term || [r.name, r.employeeCode, r.email].some((v) => (v ?? "").toLowerCase().includes(term))) &&
    (!q.location || r.location === q.location) && (!q.department || r.department === q.department) &&
    (q.state !== "active" || r.isActive) && (q.state !== "inactive" || !r.isActive));
  const sum = (k: "trainings" | "completed" | "trainingHours" | "certificates") => rows.reduce((n, r) => n + r[k], 0);
  return page(rows, q, {
    summary: {
      employees: rows.length, withTraining: rows.filter((r) => r.trainings).length, trainings: sum("trainings"),
      completed: sum("completed"), trainingHours: sum("trainingHours"), certificates: sum("certificates"),
    },
  });
}
function mockEmployeeRecord(id: number) {
  const u = users.find((x) => x.id === id);
  if (!u) return fail(404, "Employee not found");
  const trainings = [
    { enrollmentId: 1, courseId: courses[0].id, courseCode: courses[0].code, courseName: courses[0].name, category: courses[0].category,
      batchName: "Batch 1", status: "completed", statusLabel: "Pass (1 attempt)", progressPct: 100, score: 85, attemptCount: 1,
      hasScoreReport: true, trainingHours: 2, enrolledAt: "2026-10-01T09:00:00Z", startedAt: "2026-10-02T09:00:00Z",
      completedAt: "2026-10-05T09:00:00Z", dueDate: "2026-10-31", isOverdue: false, certificateId: 1, certificateNumber: "CERT-1",
      certificateIssuedAt: "2026-10-05T09:00:00Z", certificateValidUntil: "2027-10-05", certificateExpired: false },
    { enrollmentId: 2, courseId: courses[1].id, courseCode: courses[1].code, courseName: courses[1].name, category: courses[1].category,
      batchName: "Batch 2", status: "in_progress", statusLabel: "In Progress", progressPct: 40, score: null, attemptCount: 0,
      hasScoreReport: false, trainingHours: 3, enrolledAt: "2026-11-01T09:00:00Z", startedAt: "2026-11-03T09:00:00Z",
      completedAt: null, dueDate: "2026-11-30", isOverdue: true, certificateId: null, certificateNumber: null,
      certificateIssuedAt: null, certificateValidUntil: null, certificateExpired: false },
  ];
  return {
    employee: {
      userId: u.id, employeeCode: u.employeeCode, name: u.name, email: u.email, mobileNumber: null, department: u.department,
      location: u.location, designation: u.designation, role: u.roleCode, reportingTo: withManager(u).managerName,
      isActive: u.isActive, joinedAt: "2026-01-15T09:00:00Z", lastLogin: "2026-12-01T09:00:00Z",
    },
    summary: {
      trainings: 2, completed: 1, inProgress: 1, notStarted: 0, overdue: 1, completionRate: 50, trainingHours: 2, averageScore: 85,
      certificates: 1, validCertificates: 1, policies: 0, policiesAcknowledged: 0,
    },
    trainings,
    policies: null,
  };
}

const page = <T>(all: T[], q: Record<string, string>, extra?: object) => {
  const pageSize = Number(q.pageSize) || 15;
  const p = Number(q.page) || 1;
  return {
    items: all.slice((p - 1) * pageSize, p * pageSize),
    total: all.length,
    page: p,
    pageSize,
    ...extra,
  };
};

/** GET /lms/courses/search, roughly as the API does it: Active courses, every word found, any value of each filter. */
const MOCK_RATINGS: Record<number, [number, number]> = { 1: [4.5, 6], 3: [3, 2] }; // course id: [average, count]
const MOCK_LEARNERS: Record<number, number> = { 1: 12, 2: 30, 3: 4 };
function searchMockCourses(q: Record<string, string>) {
  const list = (key: string) => (q[key] ? q[key].split(",").map((v) => v.trim().toLowerCase()) : []);
  const anyOf = (wanted: string[], have: (string | null | undefined)[]) =>
    !wanted.length || have.some((v) => !!v && wanted.includes(v.toLowerCase()));
  const words = (q.q ?? "").toLowerCase().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  const items = courses
    .filter((c) => c.status === "Active")
    .map((c) => ({
      id: c.id, code: c.code, name: c.name, category: c.category, level: c.level ?? null, description: c.description ?? "",
      durationHours: c.durationHours ?? null, coverImageUrl: c.coverImageUrl ?? null, moduleCount: c.moduleCount,
      instructorName: c.instructorName ?? null, keywords: c.keywords ?? [], bands: c.bands ?? [], grades: c.grades ?? [],
      deliveryMode: c.deliveryMode ?? null, language: c.language ?? null, enrollmentOpen: c.enrollmentOpen !== false,
      publishedAt: c.publishedAt ?? null, rating: MOCK_RATINGS[c.id]?.[0] ?? null, ratingCount: MOCK_RATINGS[c.id]?.[1] ?? 0,
      learnerCount: MOCK_LEARNERS[c.id] ?? 0, myEnrollmentId: c.id === 1 ? 1 : null, isTenantCreation: c.isTenantCreation,
    }))
    .filter((c) => words.every((w) =>
      [c.name, c.code, c.description, c.instructorName, ...c.keywords, ...c.bands, ...c.grades].some((f) => !!f && f.toLowerCase().includes(w))))
    .filter((c) => anyOf(list("category"), [c.category]) && anyOf(list("level"), [c.level]) && anyOf(list("deliveryMode"), [c.deliveryMode])
      && anyOf(list("language"), [c.language]) && anyOf(list("band"), c.bands) && anyOf(list("grade"), c.grades))
    .filter((c) => (q.minHours == null || (c.durationHours ?? -1) >= Number(q.minHours)) && (q.maxHours == null || (c.durationHours != null && c.durationHours <= Number(q.maxHours))))
    .filter((c) => !q.availability || c.enrollmentOpen === (q.availability === "open"));
  const sort = q.sort ?? "title";
  const desc = (q.order ?? (sort === "title" ? "asc" : "desc")) === "desc";
  const key = (c: (typeof items)[number]): number | string =>
    sort === "published" ? (c.publishedAt ?? "") : sort === "rating" ? (c.rating ?? -1) : sort === "popularity" ? c.learnerCount : c.name.toLowerCase();
  return items.sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    const n = x < y ? -1 : x > y ? 1 : 0;
    return (desc ? -n : n) || a.name.localeCompare(b.name);
  });
}

// ---- module progress + batch scheduling mock state ----
type ModStatus = "in_progress" | "completed";
const modProgress: Record<string, { status: ModStatus; pos: number | null; completedAt: string | null }> = {};
const modKey = (enrollmentId: number | string, moduleId: number | string) => `${enrollmentId}:${moduleId}`;
/** users already enrolled in a course, for the "already assigned" flags */
const enrolledSeed: Record<number, Record<number, "enrolled" | "completed">> = { 1: { 10: "enrolled", 11: "completed" } };
function assignedMap(courseId: number) {
  const m = new Map<number, { reason: "enrolled" | "completed" | "pending_batch"; batch: string | null }>();
  for (const b of batches)
    if (b.courseId === courseId && (b.status === "pending_approval" || b.status === "scheduled"))
      for (const mem of b.members) m.set(mem.userId, { reason: "pending_batch", batch: b.name });
  for (const [uid, reason] of Object.entries(enrolledSeed[courseId] ?? {})) m.set(Number(uid), { reason, batch: null });
  return m;
}
const isAll = (v?: string) => !v || v.toUpperCase() === "ALL";
const DEPARTMENTS = ["IT", "Finance & Accounts", "Admin & Facilities", "System Administration", "Human Resources", "Talent Acquisition", "PMO", "Vendor Management", "RPO", "US Accounts"];

type Handler = (
  c: Ctx,
) => unknown | { httpStatus: number; data?: unknown } | Promise<unknown>;
/** Certificate templates: the ones this tenant made on Admin Panel > Certificate (the API lists only those). */
const ownTemplate = (id: number, name: string, layout: string, colors: string[], usedBy: string[]) => ({
  id, certificateId: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`, version: 1, name, logo: "Company Default", backgroundImage: null, colors, signatures: ["HR Department"], status: "Active",
  titleText: "Certificate of Completion", introText: "This is to certify that", showPassScore: true, layout, tenantLogo: null,
  signatureDetails: [{ enabled: true, title: "HR Department", name: "Priya", image: null }, { enabled: false, title: "", name: "", image: null }],
  owner: "tenant", usedBy,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let certTemplates: any[] = [
  ownTemplate(901, "Compliance Training", "classic", ["#5c2d91", "#f5b800", "#ffffff"], ["Fire Safety"]),
  ownTemplate(902, "Leadership Excellence", "elegant", ["#1f2a44", "#c9a227", "#f7f5ef"], []),
];
/** Kanvas's own templates: never listed here, but a new template can't take one of their names (the server checks every name). */
const kanvasTemplateNames = ["Kanvas Excellence Award"];

const st = (status: number, data?: unknown) => ({ httpStatus: status, data });

// ---- calendar: a few events around today (times in UTC), and the batches' completion deadlines ----
const atUtc = (days: number, hour: number, minute = 0) => {
  const d = new Date();
  d.setUTCHours(hour, minute, 0, 0);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().replace(".000Z", "Z");
};
const calendarEvent = (id: number, eventType: CalendarEvent["eventType"], title: string, days: number, hour: number, hours: number | null, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  key: `event-${id}`, source: "event", id, eventType, title, courseId: 1, courseName: "Workplace Safety", batchId: null, batchName: null,
  allDay: false, startsAt: atUtc(days, hour), endsAt: hours === null ? null : atUtc(days, hour + hours), status: "scheduled",
  rescheduleCount: 0, createdByName: "Asha Rao", location: null, meetingUrl: null, description: null, ...extra,
});
let calendarEvents: CalendarEvent[] = [
  calendarEvent(1, "live_class", "Fire drill walkthrough", 1, 9, 1, { meetingUrl: "https://meet.example.com/fire-drill" }),
  calendarEvent(2, "training_session", "Evacuation practice", 3, 5, 2, { location: "Training Room 4" }),
  calendarEvent(3, "examination", "Safety certification exam", 7, 6, 1.5, { location: "Hall B" }),
  calendarEvent(4, "assignment_deadline", "Hazard report submission", 5, 12, null),
  calendarEvent(5, "live_class", "Q&A with the safety officer", 2, 10, 1, { status: "cancelled", cancelReason: "The trainer is unwell." }),
];
const overlaps = (e: CalendarEvent, start: string, end: string) =>
  e.endsAt ? e.startsAt! < end && e.endsAt > start : e.startsAt! >= start && e.startsAt! < end;
const fail = (status: number, detail: string) => st(status, { detail });

const table: [RouteKey, string, Handler][] = [
  ["HRP_ADMIN", "GET", emptyPage],
  ["HRP_MY", "GET", emptyPage],
  ["HRP_REPORT_STATUS", "GET", emptyPage],
  ["HRP_REPORT_VIEWED", "GET", emptyPage],
  ["HRP_REPORT_PENDING", "GET", emptyPage],
  ["HRP_REPORT_DEPARTMENTS", "GET", emptyPage],
  ["HRP_REPORT_HISTORY", "GET", emptyPage],
  ["HRP_REPORT_EXPORT", "GET", () => ({ blobText: "policy", filename: "policy-report.xlsx" })],
  ["HRP_MY_PENDING", "GET", () => []],
  ["HRP_DASHBOARD_POLICIES", "GET", () => []],
  [
    "HRP_ADMIN_FILTERS",
    "GET",
    () => ({ locations: [], departments: DEPARTMENTS }),
  ],
  [
    "HRP_DASHBOARD",
    "GET",
    () => ({
      totalPublished: 0,
      mandatoryPublished: 0,
      pendingReview: 0,
      totalAcknowledgements: 0,
    }),
  ],
  ["AUTH_SSO_CONFIG", "GET", () => ({ enabled: false })],
  [
    "AUTH_LOGIN",
    "POST",
    (c) => {
      const identifier = c.body.identifier ?? c.body.employeeCode; // employeeCode: older callers
      const role = (
        identifier === "learner"
          ? "employee"
          : identifier === "manager"
            ? "manager"
            : "admin"
      ) as Me["role"];
      sessionUser = {
        id: role === "admin" ? 1 : 5,
        employeeCode: identifier,
        name: role === "admin" ? "Asha Rao" : "Rohit Das",
        role,
        tenant,
        privileges: [...roles.find((r) => r.code === role)!.privileges],
      };
      return {
        accessToken: `mock-token-${++tokenSeq}`,
        expiresIn: 900,
        user: sessionUser,
      };
    },
  ],
  [
    "AUTH_REFRESH",
    "POST",
    () =>
      sessionUser
        ? { accessToken: `mock-token-${++tokenSeq}`, expiresIn: 900 }
        : fail(401, "No session"),
  ],
  [
    "AUTH_LOGOUT",
    "POST",
    () => {
      sessionUser = null;
      return st(204);
    },
  ],
  [
    "AUTH_ME",
    "GET",
    () => {
      if (!sessionUser) return fail(401, "Not authenticated");
      sessionUser = {
        ...sessionUser,
        privileges: [
          ...roles.find((r) => r.code === sessionUser!.role)!.privileges,
        ],
      };
      return sessionUser;
    },
  ],
  [
    "AUTH_CHANGE_PASSWORD",
    "POST",
    (c) =>
      c.body.currentPassword === "wrong"
        ? fail(422, "Current password is incorrect.")
        : st(204),
  ],
  ["HEALTH", "GET", () => ({ status: "ok" })],
  [
    "USER_FILTER_OPTIONS",
    "GET",
    () => {
      const active = users.filter((u) => u.isActive);
      const uniq = (a: (string | null | undefined)[]) => [...new Set(a.filter((x): x is string => !!x))].sort();
      return { locations: uniq(active.map((u) => u.location)), departments: DEPARTMENTS };
    },
  ],
  ["JOB_TITLES", "GET", () => [{ name: "Lead Engineer", org: "Tech", band: "Doer Lead", grade: "G2" }, { name: "Executive", org: "Support", band: "Doer", grade: "G2" }]],
  ["DEPARTMENTS", "GET", () => DEPARTMENTS],
  [
    // before "USER" (/lms/users/{id}) so "reporting-to" is not read as a user id
    "USER_REPORTING_TO",
    "GET",
    () =>
      users
        .filter((u) => u.isActive && REPORTING_ROLES.includes(u.roleCode))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((u) => ({ id: u.id, name: u.name, roleCode: u.roleCode, roleName: roles.find((r) => r.code === u.roleCode)?.name ?? u.roleCode })),
  ],
  [
    "USERS",
    "GET",
    (c) => {
      let list = users.filter(
        (u) =>
          !c.query.q ||
          (u.name + u.employeeCode)
            .toLowerCase()
            .includes(c.query.q.toLowerCase()),
      );
      if (c.query.roleCode)
        list = list.filter((u) => u.roleCode === c.query.roleCode);
      if (c.query.isActive)
        list = list.filter((u) => String(u.isActive) === c.query.isActive);
      if (!isAll(c.query.department))
        list = list.filter((u) => u.department === c.query.department);
      if (!isAll(c.query.location))
        list = list.filter((u) => u.location === c.query.location);
      if (!c.query.courseId) return page(list.map(withManager), c.query);
      const assigned = assignedMap(Number(c.query.courseId));
      const items = list.map((u) => ({
        ...withManager(u),
        alreadyAssigned: assigned.has(u.id),
        assignedReason: assigned.get(u.id)?.reason ?? null,
        assignedBatchName: assigned.get(u.id)?.batch ?? null,
      }));
      const assignedCount = items.filter((u) => u.alreadyAssigned).length;
      return page(items, c.query, { eligibleCount: items.length - assignedCount, assignedCount });
    },
  ],
  [
    "USERS",
    "POST",
    (c) => {
      if (users.some((u) => u.employeeCode === c.body.employeeCode))
        return fail(409, "Employee code already exists.");
      if (c.body.email && users.some((u) => u.email === c.body.email))
        return fail(409, "Email already in use");
      const bad = badManager(c.body.managerUserId);
      if (bad) return bad;
      const u: LmsUser = {
        id: users.length + 1,
        isActive: true,
        ...c.body,
        name: c.body.name,
      };
      users.push(u);
      return st(201, { ...withManager(u), temporaryPassword: "Temp#1234" });
    },
  ],
  ["USERS_EXPORT", "GET", () => ({ blobText: "Emp Type,Group,Emp ID,Emp Name,DOJ,Band,Grade,Designation,L1 Manager,L2 Manager,Client,Total Experience,Corporate Mail ID,Department,Location,Gender,Status\n", filename: "users_template.xlsx" })],
  [
    "USERS_IMPORT",
    "POST",
    (c) => {
      const file = c.form?.get("file");
      const name = typeof file === "object" && file !== null ? file.name : ""; // not `instanceof File`: another realm's File in tests
      const rejected = (errors: string[], detail = "The file has errors, so nothing was imported") =>
        st(422, { detail, errors });
      if (!name.toLowerCase().endsWith(".xlsx")) return rejected(["Upload the Excel template as an .xlsx file."]);
      if (/bad/i.test(name))
        return rejected([
          "Row 3: Location can contain letters, numbers and hyphens only, with a single space between words (at most 120 characters)",
          "Row 3: Corporate Mail ID is not a valid email address",
          "Row 5: Emp ID 'EMP1' is repeated: it is already used in row 2",
          "Row 7: Emp Name is required",
        ]);
      return { created: 2, updated: 1, skipped: 0 };
    },
  ],
  ["USER_RESET_PASSWORD", "POST", () => ({ temporaryPassword: "Reset#5678" })],
  [
    "USER",
    "PATCH",
    (c) => {
      const u = users.find((x) => x.id === Number(c.params.id));
      if (!u) return fail(404, "Not found");
      const bad = c.body.managerUserId === u.id ? fail(404, "Manager not found") : badManager(c.body.managerUserId);
      if (bad) return bad;
      if (c.body.employeeCode && users.some((x) => x.id !== u.id && x.employeeCode === c.body.employeeCode))
        return fail(409, "Employee code already exists");
      Object.assign(u, c.body);
      return withManager(u);
    },
  ],
  ["ROLES", "GET", () => roles],
  ["PRIVILEGES", "GET", () => privileges],
  [
    "ROLE_PRIVILEGES_RESET",
    "POST",
    (c) => {
      const r = roles.find((x) => x.id === Number(c.params.roleId))!;
      r.privileges = [...defaults[r.code]];
      return r;
    },
  ],
  [
    "ROLE_PRIVILEGES",
    "PUT",
    (c) => {
      const r = roles.find((x) => x.id === Number(c.params.roleId));
      if (!r) return fail(404, "Role not found");
      const set: string[] = c.body.privileges;
      if (
        r.code === "admin" &&
        (!set.includes("role.manage") || !set.includes("user.manage"))
      )
        return fail(
          409,
          "The admin role cannot lose Manage Roles and Privileges or Manage Users.",
        );
      r.privileges = set;
      return r;
    },
  ],
  ["SETTINGS", "GET", () => settings],
  [
    "SETTINGS",
    "PUT",
    (c) => {
      settings = c.body;
      return settings;
    },
  ],
  [
    "NOTIFICATION_LOGS",
    "GET",
    (c) =>
      page(
        logs.filter(
          (l) =>
            (!c.query.status || l.status === c.query.status) &&
            (!c.query.eventType || l.eventType === c.query.eventType) &&
            (!c.query.q || (l.recipient ?? "").includes(c.query.q)),
        ),
        c.query,
      ),
  ],
  ["MY_NOTIFICATIONS_UNREAD_COUNT", "GET", () => ({ unreadCount: unreadCount() })],
  [
    "MY_NOTIFICATIONS",
    "GET",
    (c) => {
      const want = c.query.status;
      const list = inbox.filter((n) => (want === "unread" ? !n.isRead : want === "read" ? n.isRead : true)
        && (!c.query.eventType || n.eventType === c.query.eventType));
      return page(list, c.query, { unreadCount: unreadCount() });
    },
  ],
  [
    "MY_NOTIFICATIONS_READ_ALL",
    "POST",
    () => {
      const updated = unreadCount();
      inbox = inbox.map((n) => (n.isRead ? n : { ...n, isRead: true, readAt: new Date().toISOString() }));
      return { updated, unreadCount: 0 };
    },
  ],
  [
    "MY_NOTIFICATION",
    "PATCH",
    (c) => {
      const n = inbox.find((x) => x.id === Number(c.params.id));
      if (!n) return fail(404, "Notification not found");
      Object.assign(n, { isRead: c.body.isRead, readAt: c.body.isRead ? new Date().toISOString() : null });
      return n;
    },
  ],
  [
    "MY_NOTIFICATION",
    "DELETE",
    (c) => {
      inbox = inbox.filter((x) => x.id !== Number(c.params.id));
      return st(204);
    },
  ],
  ["EMAIL_SETTINGS", "GET", () => emailSettings],
  [
    "EMAIL_SETTINGS",
    "PUT",
    (c) => {
      const { brevoApiKey, smtpPassword, ...rest } = c.body;
      emailSettings = {
        ...emailSettings,
        ...rest,
        saved: true,
        configured: true,
        hasBrevoApiKey: emailSettings.hasBrevoApiKey || !!brevoApiKey,
        hasSmtpPassword: emailSettings.hasSmtpPassword || !!smtpPassword,
      };
      return emailSettings;
    },
  ],
  ["EMAIL_SETTINGS_TEST", "POST", () => ({ status: "sent", error: null })],
  [
    "NOTIFICATION_TYPES",
    "GET",
    () => ({
      types: notificationTypes,
      recipientGroups: [
        { code: "learner", name: "Learner", description: "The learner the notification is about" },
        { code: "reporting_manager", name: "Reporting manager", description: "The learner's reporting manager, as a copy" },
        { code: "admin", name: "Administrators", description: "Every active admin, as a copy" },
        { code: "hr", name: "HR", description: "Every active HR user, as a copy" },
      ],
      emailNotifications: true,
      emailConfigured: false,
      maxReminders: 5,
      maxReminderDays: 90,
    }),
  ],
  [
    "NOTIFICATION_TYPE",
    "PUT",
    (c) => {
      const t = notificationTypes.find((x) => x.eventType === c.params.eventType);
      if (!t) return fail(404, "Not found");
      const bad = [...String(Object.values(c.body).join(" ")).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).filter((k) => !t.placeholders.includes(k));
      if (bad.length) return st(422, { detail: [{ loc: ["body"], msg: `Unknown variable '${bad[0]}'` }] });
      Object.assign(t, Object.fromEntries(Object.entries(c.body).filter(([, v]) => v !== undefined && v !== null)), { isCustomized: true });
      return t;
    },
  ],
  [
    "NOTIFICATION_TYPE_RESET",
    "POST",
    (c) => {
      const i = notificationTypes.findIndex((x) => x.eventType === c.params.eventType);
      if (i < 0) return fail(404, "Not found");
      notificationTypes[i] = JSON.parse(JSON.stringify(defaultTypes[i]));
      return notificationTypes[i];
    },
  ],
  [
    "NOTIFICATION_TYPE_PREVIEW",
    "POST",
    (c) => {
      const t = notificationTypes.find((x) => x.eventType === c.params.eventType);
      if (!t) return fail(404, "Not found");
      const v = { ...t, ...c.body };
      return { subject: fillSample(v.subject), html: fillSample(v.bodyHtml), inappTitle: fillSample(v.inappTitle), inappBody: fillSample(v.inappBody) };
    },
  ],
  [
    "NOTIFICATION_TYPE_TEST",
    "POST",
    (c) => {
      const t = notificationTypes.find((x) => x.eventType === c.params.eventType);
      if (!t) return fail(404, "Not found");
      inbox = [{ id: Math.max(0, ...inbox.map((n) => n.id)) + 1, eventType: t.eventType, eventName: t.name,
        title: `[Test] ${fillSample(t.inappTitle)}`, message: fillSample(t.inappBody), isRead: false, createdAt: new Date().toISOString() }, ...inbox];
      return { inApp: true, emailStatus: "skipped_not_configured", emailError: null, toAddr: null };
    },
  ],
  [
    "NOTIFICATION_LOGS_SUMMARY",
    "GET",
    () => {
      const count = (st_: string) => logs.filter((l) => l.status === st_).length;
      return {
        total: logs.length, sent: count("sent"), pending: count("pending"), failed: count("failed"),
        skipped: count("skipped_no_recipient") + count("skipped_not_configured"), inAppRead: 0, inAppUnread: 0, byChannelAndStatus: [],
      };
    },
  ],
  ["NOTIFICATION_LOGS_EXPORT", "GET", (c) => ({ blobText: "Sent At,Notification\n", filename: `notification-history.${c.query.format ?? "xlsx"}` })],
  [
    "NOTIFICATION_LOG_RESEND",
    "POST",
    (c) => {
      const l = logs.find((x) => x.id === Number(c.params.id));
      if (!l) return fail(404, "Notification not found");
      if (l.status !== "failed") return fail(409, "Only an e-mail that failed or was skipped can be resent");
      l.status = "pending";
      return l;
    },
  ],
  [
    "ANNOUNCEMENTS",
    "GET",
    (c) => page(announcements.filter((a) => (c.query.includeWithdrawn === "true" || a.isActive)
      && (!c.query.courseId || a.courseId === Number(c.query.courseId))
      && (!c.query.audienceType || a.audienceType === c.query.audienceType)), c.query),
  ],
  [
    "ANNOUNCEMENTS",
    "POST",
    (c) => {
      const b = c.body;
      const course = b.audienceType === "course" ? courses.find((x) => x.id === Number(b.courseId)) : undefined;
      if (b.audienceType === "course" && !course) return fail(404, "Course not found");
      const members = audienceMembers(b);
      if (!members.length) return fail(422, "Nobody matches this audience, so nobody would get it");
      const batchName = batches.find((x) => x.batchId === b.batchId)?.name ?? null;
      const label = course ? (batchName ? `${course.name} · ${batchName}` : course.name)
        : b.audienceType === "people" ? members.map((m) => m.name).slice(0, 2).join(", ")
        : [b.audienceType === "roles" ? (b.roles as string[]).map((r) => roles.find((x) => x.code === r)?.name ?? r).join(", ") : "Everyone",
          [...(b.departments ?? []), ...(b.locations ?? [])].join(" · ")].filter(Boolean).join(" · ");
      const a: Announcement = { id: Math.max(0, ...announcements.map((x) => x.id)) + 1, audienceType: b.audienceType, audienceLabel: label,
        audience: { roles: b.roles ?? [], departments: b.departments ?? [], locations: b.locations ?? [], userIds: b.userIds ?? [] },
        priority: b.priority ?? "normal", courseId: course?.id ?? null, courseName: course?.name ?? null,
        batchId: b.batchId ?? null, batchName, title: b.title, message: b.message, recipientCount: members.length, isActive: true,
        postedByName: sessionUser?.name ?? null, createdAt: new Date().toISOString() };
      announcements = [a, ...announcements];
      return st(201, a);
    },
  ],
  [
    "ANNOUNCEMENT_AUDIENCE_OPTIONS",
    "GET",
    () => st(200, {
      everyone: users.filter((u) => u.isActive !== false).length,
      roles: roles.map((r) => ({ code: r.code, name: r.name, count: users.filter((u) => u.isActive !== false && u.roleCode === r.code).length })),
      departments: countBy("department"),
      locations: countBy("location"),
    }),
  ],
  [
    "ANNOUNCEMENT_AUDIENCE_PREVIEW",
    "POST",
    (c) => {
      const members = audienceMembers(c.body);
      return st(200, { count: members.length, label: "", sample: members.slice(0, 6).map((m) => m.name), inApp: true, email: true, enabled: true });
    },
  ],
  [
    "ANNOUNCEMENT_PEOPLE",
    "GET",
    (c) => st(200, users.filter((u) => u.isActive !== false && `${u.name} ${u.email}`.toLowerCase().includes((c.query.q ?? "").toLowerCase()))
      .slice(0, 20).map((u) => ({ id: u.id, name: u.name, email: u.email, department: u.department, roleName: roles.find((r) => r.code === u.roleCode)?.name }))),
  ],
  [
    "ANNOUNCEMENT",
    "DELETE",
    (c) => {
      announcements = announcements.map((a) => (a.id === Number(c.params.id) ? { ...a, isActive: false } : a));
      return st(204);
    },
  ],
  [
    "AUTH_TIME_ZONE",
    "PUT",
    (c) => {
      if (!sessionUser) return fail(401, "Not authenticated");
      sessionUser = { ...sessionUser, timeZone: c.body.timeZone || null };
      return sessionUser;
    },
  ],
  [
    "CALENDAR_EVENTS",
    "GET",
    (c) => {
      const { start, end } = c.query;
      const items = calendarEvents.filter((e) => overlaps(e, start, end)
        && (c.query.includeCancelled !== "false" || e.status !== "cancelled")
        && (!c.query.courseId || e.courseId === Number(c.query.courseId)));
      const startDay = start.slice(0, 10);
      const endDay = end.slice(0, 10);
      const deadlines: CalendarEvent[] = batches
        .filter((b) => b.status === "scheduled" && (!c.query.courseId || b.courseId === Number(c.query.courseId)))
        .map((b) => ({ b, day: b.dueDate ?? b.endDate }))
        .filter(({ day }) => day >= startDay && day <= endDay)
        .map(({ b, day }) => ({
          key: `batch-${b.batchId}`, source: "batch", eventType: "course_deadline", title: `${b.courseName}: completion deadline`,
          courseId: b.courseId, courseName: b.courseName, batchId: b.batchId, batchName: b.name, allDay: true, date: day,
          status: "scheduled", rescheduleCount: 0, learnerCount: b.memberCount,
        }));
      return { items: [...items, ...deadlines], timeZone: sessionUser?.timeZone || tenant.timeZone };
    },
  ],
  [
    "CALENDAR_EVENTS",
    "POST",
    (c) => {
      const course = courses.find((x) => x.id === Number(c.body.courseId));
      if (!course) return fail(404, "Course not found");
      if (!c.body.title || c.body.title.trim().length < 3) return st(422, { detail: [{ loc: ["body", "title"], msg: "Enter a title of 3 characters or more" }] });
      const id = Math.max(0, ...calendarEvents.map((e) => e.id ?? 0)) + 1;
      const ev: CalendarEvent = {
        key: `event-${id}`, source: "event", id, eventType: c.body.eventType, title: c.body.title, description: c.body.description ?? null,
        location: c.body.location ?? null, meetingUrl: c.body.meetingUrl ?? null, courseId: course.id, courseName: course.name,
        batchId: c.body.batchId ?? null, batchName: batches.find((b) => b.batchId === c.body.batchId)?.name ?? null, allDay: false,
        startsAt: new Date(c.body.startsAt).toISOString().replace(".000Z", "Z"),
        endsAt: c.body.endsAt ? new Date(c.body.endsAt).toISOString().replace(".000Z", "Z") : null,
        status: "scheduled", rescheduleCount: 0, createdByName: sessionUser?.name ?? null,
      };
      calendarEvents = [...calendarEvents, ev];
      return st(201, { event: ev, notified: 12 });
    },
  ],
  [
    "CALENDAR_EVENT",
    "GET",
    (c) => calendarEvents.find((e) => e.id === Number(c.params.id)) ?? fail(404, "Event not found"),
  ],
  [
    "CALENDAR_EVENT",
    "PUT",
    (c) => {
      const old = calendarEvents.find((e) => e.id === Number(c.params.id));
      if (!old) return fail(404, "Event not found");
      if (old.status === "cancelled") return fail(409, "This event was cancelled; schedule a new one instead");
      const startsAt = new Date(c.body.startsAt).toISOString().replace(".000Z", "Z");
      const endsAt = c.body.endsAt ? new Date(c.body.endsAt).toISOString().replace(".000Z", "Z") : null;
      const moved = startsAt !== old.startsAt || endsAt !== old.endsAt;
      const ev: CalendarEvent = {
        ...old, eventType: c.body.eventType, title: c.body.title, description: c.body.description ?? null,
        location: c.body.location ?? null, meetingUrl: c.body.meetingUrl ?? null, startsAt, endsAt,
        ...(moved ? { previousStartsAt: old.startsAt, rescheduleCount: old.rescheduleCount + 1 } : {}),
      };
      calendarEvents = calendarEvents.map((e) => (e.id === ev.id ? ev : e));
      return { event: ev, notified: 12 };
    },
  ],
  [
    "CALENDAR_EVENT_CANCEL",
    "POST",
    (c) => {
      const old = calendarEvents.find((e) => e.id === Number(c.params.id));
      if (!old) return fail(404, "Event not found");
      if (old.status === "cancelled") return fail(409, "This event is already cancelled");
      const ev: CalendarEvent = { ...old, status: "cancelled", cancelReason: c.body.reason ?? null, cancelledAt: new Date().toISOString() };
      calendarEvents = calendarEvents.map((e) => (e.id === ev.id ? ev : e));
      return { event: ev, notified: 12 };
    },
  ],
  [
    "REPORT_COMPLETION",
    "GET",
    (c) => {
      const rows = completionRows.filter(
        (r) =>
          (!c.query.status || r.status === c.query.status) &&
          (!c.query.org || c.query.org.split(",").includes(r.org ?? "")) &&
          (!c.query.band || c.query.band.split(",").includes(r.band ?? "")) &&
          (!c.query.grade || c.query.grade.split(",").includes(r.grade ?? "")) &&
          (!c.query.department || c.query.department.split(",").includes(r.department ?? "")) &&
          (!c.query.q ||
            (r.employeeCode ?? '')
              .toLowerCase()
              .includes(c.query.q.toLowerCase())),
      );
      const completed = rows.filter((r) => r.status === "completed").length;
      return page(rows, c.query, {
        summary: {
          total: rows.length,
          completed,
          inProgress: rows.filter((r) => r.status === "in_progress").length,
          enrolled: rows.filter((r) => r.status === "enrolled").length,
          completionRate: rows.length ? Math.round((completed / rows.length) * 100) : 0,
          certificatesIssued: completed,
          overdue: 2,
        },
      });
    },
  ],
  [
    "REPORT_COMPLETION_FILTERS",
    "GET",
    () => ({
      titles: Array.from({ length: 12 }, (_, i) => ({
        name: `Title ${i + 1}`,
        org: i % 2 ? "Support" : "Tech",
        band: `B${(i % 3) + 1}`,
        grade: `G${(i % 4) + 1}`,
      })),
      bands: ["B1", "B2", "B3"],
      grades: ["G1", "G2", "G3", "G4"],
      departments: DEPARTMENTS,
      courses: courses.map((c) => ({ id: c.id, name: c.name })),
      batches: [
        { batchId: "00000000-0000-0000-0000-000000000001", name: "Batch 1", courseId: courses[0].id },
        { batchId: "00000000-0000-0000-0000-000000000002", name: "Batch 2", courseId: courses[1].id },
      ],
    }),
  ],
  [
    "REPORT_SCORE_REPORT",
    "GET",
    (c) => ({
      enrollmentId: Number(c.params.id),
      employeeName: "Asha Rao",
      email: "asha@example.test",
      courseName: courses[0].name,
      passScore: 70,
      attempts: [
        {
          attemptNo: 1,
          scoredMarks: 1,
          totalMarks: 2,
          scorePct: 50,
          passed: false,
          submittedAt: "2026-10-04T10:00:00Z",
          questions: [
            {
              text: "Which colour is the safety exit sign?",
              marks: 1,
              isCorrect: true,
              explanation: null,
              options: [
                { text: "Green", isCorrect: true, selected: true },
                { text: "Red", isCorrect: false, selected: false },
              ],
            },
            {
              text: "Who may reset the alarm?",
              marks: 1,
              isCorrect: false,
              explanation: "Only the fire marshal.",
              options: [
                { text: "Anyone", isCorrect: false, selected: true },
                { text: "The fire marshal", isCorrect: true, selected: false },
              ],
            },
          ],
        },
      ],
    }),
  ],
  [
    "REPORT_GROUP_TRAINING",
    "GET",
    () => {
      const items = ["Pune", "Mumbai", "Chennai"].map((location, i) => ({
        location,
        employees: 40 + i * 5,
        elearningSessions: 6 + i,
        participants: 30 + i * 4,
        totalTrainingHours: 90 + i * 12,
        male: 20 + i,
        female: 10 + i * 3,
        pendingParticipants: 10 + i,
      }));
      const sum = (k: Exclude<keyof (typeof items)[number], "location">) =>
        items.reduce((n, r) => n + r[k], 0);
      return {
        items,
        total: items.length,
        page: 1,
        pageSize: items.length,
        totals: {
          location: "TOTAL",
          employees: sum("employees"),
          elearningSessions: sum("elearningSessions"),
          participants: sum("participants"),
          totalTrainingHours: sum("totalTrainingHours"),
          male: sum("male"),
          female: sum("female"),
          pendingParticipants: sum("pendingParticipants"),
        },
      };
    },
  ],
  [
    "REPORT_CATEGORY",
    "GET",
    () => {
      const items = ["Safety", "Compliance", "IT"].map((category, i) => ({
        category,
        elearningSessions: 4 + i,
        participants: 25 + i * 6,
        totalHours: 60 + i * 10,
        hoursPerEmployee: 2.1 + i * 0.3,
        pendingParticipants: 8 - i,
      }));
      return {
        items,
        total: items.length,
        page: 1,
        pageSize: items.length,
        totals: {
          category: "TOTAL",
          elearningSessions: 15,
          participants: 87,
          totalHours: 210,
          hoursPerEmployee: 2.4,
          pendingParticipants: 21,
        },
      };
    },
  ],
  [
    "REPORT_PARTICIPATION",
    "GET",
    (c) => {
      const done = c.query.view === "completed";
      const rows = completionRows
        .filter((r) => (r.status === "completed") === done)
        .map((r) => ({
          enrollmentId: r.enrollmentId,
          employeeCode: r.employeeCode,
          employeeName: r.employeeName,
          email: r.email,
          location: users[r.enrollmentId + 1].location,
          department: r.department,
          courseName: r.courseName,
          category: r.category ?? "Uncategorised",
          status: r.status,
          progressPct: r.progressPct,
          completedAt: r.completedAt,
          daysPending: done ? null : 12,
        }));
      return page(rows, c.query, {
        keys: ["Compliance", "IT", "Safety"],
        pendingEmployees: 7,
      });
    },
  ],
  [
    "REPORT_FEEDBACK",
    "GET",
    (c) => {
      const list = [
        { id: 1, name: "Workplace Safety", responses: 52 },
        { id: 2, name: "Data Privacy", responses: 9 },
      ];
      const chosen = list.find((x) => String(x.id) === c.query.courseId) ?? list[0];
      return {
        courseId: chosen.id,
        courseName: chosen.name,
        courses: list,
        responseCount: chosen.responses,
        completedCount: 80,
        responseRate: 65,
        scale: [
          { value: 5, label: "Strongly agree" },
          { value: 4, label: "Agree" },
          { value: 3, label: "Neutral" },
          { value: 2, label: "Disagree" },
          { value: 1, label: "Strongly disagree" },
        ],
        trainerAvg: 4.3,
        contentAvg: 4.1,
        overallAvg: 4.2,
        combinedAvg: 4.15,
        overallDist: { excellent: 20, good: 22, average: 7, poor: 2, very_poor: 1 },
        overallRatings: [
          { code: "excellent", label: "Excellent" },
          { code: "good", label: "Good" },
          { code: "average", label: "Average" },
          { code: "poor", label: "Poor" },
          { code: "very_poor", label: "Very poor" },
        ],
        statements: Array.from({ length: 10 }, (_, i) => ({
          key: `q${i + 1}`,
          text: `Statement ${i + 1}`,
          avg: 3.8 + (i % 5) / 5,
          count: 52,
          dist: { "5": 23, "4": 20, "3": 6, "2": 2, "1": 1 },
        })),
        comments: [
          {
            employeeName: "Meera Iyer",
            department: "HR",
            location: "Pune",
            overallRating: "Excellent",
            submittedAt: "2026-10-05T09:00:00Z",
            text: "Very practical examples.",
          },
        ],
      };
    },
  ],
  [
    "REPORT_COMPLETION_EXPORT",
    "GET",
    () => ({ blobText: "employee,course", filename: "completion.xlsx" }),
  ],
  [
    "REPORT_GROUP_TRAINING_EXPORT",
    "GET",
    () => ({ blobText: "location", filename: "group-training.xlsx" }),
  ],
  [
    "REPORT_CATEGORY_EXPORT",
    "GET",
    () => ({ blobText: "category", filename: "category.xlsx" }),
  ],
  [
    "REPORT_FEEDBACK_EXPORT",
    "GET",
    () => ({ blobText: "statement", filename: "feedback.xlsx" }),
  ],
  ["REPORT_REMINDERS", "POST", () => ({ queued: 7 })],
  // the fixed paths before REPORT_EMPLOYEE_RECORD (/employee-history/{id}), which would take "filters" for an id
  ["REPORT_EMPLOYEE_HISTORY_FILTERS", "GET", () => ({ locations: ["Chennai", "Mumbai", "Pune"], departments: ["Finance", "HR", "Operations", "Sales"] })],
  ["REPORT_EMPLOYEE_HISTORY_EXPORT", "GET", () => ({ blobText: "employee", filename: "employee-history.xlsx" })],
  ["REPORT_EMPLOYEE_HISTORY", "GET", (c) => mockEmployeeHistory(c.query)],
  ["REPORT_EMPLOYEE_RECORD_EXPORT", "GET", () => ({ blobText: "course", filename: "employee-record.xlsx" })],
  ["REPORT_EMPLOYEE_RECORD", "GET", (c) => mockEmployeeRecord(Number(c.params.id))],
  ["MY_TRAINING_HISTORY_EXPORT", "GET", () => ({ blobText: "course", filename: "my-training-history.xlsx" })],
  ["MY_TRAINING_HISTORY", "GET", () => mockEmployeeRecord(sessionUser?.id ?? 1)],
  // before COURSE (/lms/courses/{id}), which would take "search" for an id
  ["COURSE_SEARCH", "GET", (c) => page(searchMockCourses(c.query), c.query)],
  [
    "COURSE_SEARCH_OPTIONS",
    "GET",
    () => {
      const live = courses.filter((c) => c.status === "Active");
      const values = (pick: (c: CourseDetail) => (string | null | undefined)[]) =>
        [...new Set(live.flatMap(pick).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      return {
        categories: authoringCategories,
        levels: ["Foundation", "Intermediate", "Advanced"],
        deliveryModes: ["Self-paced", "Instructor-led", "Virtual instructor-led", "Blended"],
        languages: values((c) => [c.language]),
        bands: values((c) => c.bands ?? []),
        grades: values((c) => c.grades ?? []),
        maxDurationHours: Math.max(...live.map((c) => c.durationHours ?? 0)),
      };
    },
  ],
  ["COURSES", "GET", () => courses.filter((c) => c.status === "Active").map(({ modules: _m, ...c }) => c as Course)],
  [
    "CONTENT_COURSES",
    "GET",
    (c) => {
      const wanted = String(c.query.status ?? "all").toLowerCase();
      if (!["all", "active", "inactive"].includes(wanted)) return fail(422, "status must be Active, Inactive or All");
      return courses
        .filter((x) => (c.query.isTenantCreation === "true" ? x.isTenantCreation : true))
        .filter((x) => wanted === "all" || x.status.toLowerCase() === wanted)
        .map(listed);
    },
  ],
  [
    "CONTENT_QUIZ",
    "GET",
    (c) => (courses.some((x) => x.id === Number(c.params.courseId)) ? (quizzes[Number(c.params.courseId)] ?? []) : fail(404, "Course not found")),
  ],
  [
    "CONTENT_PREVIEW",
    "POST",
    () => ({ playerUrl: "/lms/content/1/player", expiresIn: 900 }),
  ],
  ["AUTHORING_OPTIONS", "GET", () => ({
    categoryTypes: authoringCategories,
    certificateTemplateOptions: [
      { id: 2, certificateId: "00000000-0000-4000-8000-000000000002", name: "Compliance Training" },
      { id: 3, certificateId: "00000000-0000-4000-8000-000000000003", name: "Leadership Excellence" },
    ],
    levels: ["Foundation", "Intermediate", "Advanced"],
    deliveryModes: ["Self-paced", "Instructor-led", "Virtual instructor-led", "Blended"],
    languageOptions: ["English", "Hindi"],
    keywordOptions: ["evacuation", "fire", "passwords", "phishing"],
  })],
  // ---- certificate templates (Admin Panel > Certificate): the tenant's own (two to start with; new ones are added here)
  ["CERTIFICATE_TEMPLATES", "GET", () => certTemplates],
  [
    "CERTIFICATE_TEMPLATES",
    "POST",
    (c) => {
      const name = String(c.body?.name ?? "").trim();
      if (!name) return fail(422, "Enter a template name");
      if ([...certTemplates.map((t) => t.name), ...kanvasTemplateNames].some((n) => n.toLowerCase() === name.toLowerCase()))
        return fail(409, `A certificate template named '${name}' already exists. Use a different name.`);
      const id = ++nextId;
      const made = { ...c.body, name, id, certificateId: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`, version: 1, owner: "tenant", usedBy: [] };
      certTemplates = [...certTemplates, made];
      return st(201, made);
    },
  ],
  [
    "CERTIFICATE_TEMPLATE",
    "PUT",
    (c) => {
      const found = certTemplates.find((t) => t.certificateId === c.params.certificateId);
      if (!found || found.owner !== "tenant") return fail(404, "Certificate template not found");
      const { reason, ...changes } = c.body ?? {};
      if (changes.status === "Inactive" && found.status === "Active" && found.usedBy?.length)
        return fail(409, `${found.name} is the certificate template of ${found.usedBy.length} course(s). Choose another certificate template on them first, then deactivate it.`);
      if (changes.status === "Inactive" && found.status === "Active" && String(reason ?? "").trim().length < 3)
        return fail(422, "Please give a reason for deactivating this template");
      // a change to the template itself is saved as a new version (new id, same certificateId, version + 1); a status switch alone changes it in place
      const design = Object.keys(changes).some((k) => k !== "status");
      const next = { ...found, ...changes, name: found.name, ...(design ? { id: ++nextId, version: found.version + 1 } : {}) }; // a name never changes once created
      certTemplates = certTemplates.map((t) => (t.id === found.id ? next : t));
      return next;
    },
  ],
  ["CERTIFICATE_DEFAULT_LOGO", "GET", () => ({ logo: null })],
  // an upload comes back as its preview URL, as the API gives it
  [
    "CERTIFICATE_UPLOAD_IMAGE",
    "POST",
    (c) => (c.form?.get("file") ? { image: `/certificate-templates/uploads/${(++nextId).toString(16).padStart(32, "0")}.png` } : fail(422, "No file")),
  ],
  [
    "CERTIFICATE_UPLOAD_SIGNATURE",
    "POST",
    (c) => (c.form?.get("file") ? { signatureImage: `/certificate-templates/uploads/${(++nextId).toString(16).padStart(32, "a")}.png` } : fail(422, "No file")),
  ],
  ["AUTHORING_UPLOAD_COVER", "POST", (c) => (c.form?.get("file") ? { coverImage: `cover-${++nextId}.png` } : fail(422, "No file"))],
  [
    "AUTHORING_UPLOAD_MEDIA",
    "POST",
    (c) => (c.form?.get("file") ? { media: `media-${++nextId}.${c.query.kind === "video" ? "mp4" : c.query.kind === "document" ? "pdf" : "png"}` } : fail(422, "No file")),
  ],
  [
    "AUTHORING_UPLOAD_SCORM",
    "POST",
    (c) => {
      const file = c.form?.get("file");
      if (!file || typeof file === "string") return fail(422, "No file");
      return {
        packageId: `pkg-${++nextId}`,
        title: "Uploaded SCORM",
        version: "1.2",
        launchFile: "index.html",
        modules: [{ id: "m1", title: "Lesson 1", href: "index.html" }],
        sizeBytes: (file as File).size,
        fileCount: 4,
      };
    },
  ],
  [
    "AUTHORING_COURSES",
    "POST",
    (c) => {
      const b = c.body;
      const code = String(b.code ?? "").trim().toUpperCase() || `GEN-${++nextId}`;
      if (courses.some((x) => x.code.toUpperCase() === code)) return fail(409, `Course code '${code}' is already in use`);
      const course: CourseDetail = {
        id: ++nextId,
        code,
        name: b.name,
        category: b.category,
        level: b.level,
        description: b.description,
        learningOutcomes: b.learningOutcomes ?? [],
        durationHours: b.durationHours ?? 0,
        passScore: b.passScore ?? 0,
        quizQuestionsPerAttempt: b.quizQuestionCount ?? null,
        certValidMonths: b.certValidMonths ?? null,
        completionMessage: b.completionMessage ?? null,
        coverImageUrl: b.coverImage ? `/lms/authoring/covers/${b.coverImage}` : null,
        hasScorm: false,
        moduleCount: 0,
        isTenantCreation: true,
        courseCertificateId: b.certificateId ?? null,
        tenantCertificateId: "00000000-0000-4000-8000-000000000001",
        tenantCertificateName: null,
        status: "Active",
        modules: [],
        instructorName: b.instructorName ?? null,
        keywords: b.keywords ?? [],
        bands: b.bands ?? [],
        grades: b.grades ?? [],
        deliveryMode: b.deliveryMode ?? null,
        language: b.language ?? null,
        enrollmentOpen: b.enrollmentOpen ?? true,
        publishedAt: new Date().toISOString(),
      };
      courses.push(course);
      return st(201, { ...course, certificateId: course.courseCertificateId, tenantCreatorId: 1 });
    },
  ],
  [
    "AUTHORING_COURSE",
    "PUT",
    (c) => {
      const course = tenantCourse(c.params.courseId);
      if (!course) return fail(404, "Course not found");
      const { quizQuestionCount, coverImage, status, reason: _reason, certificateId, ...rest } = c.body;
      Object.assign(course, rest);
      if (certificateId !== undefined) course.courseCertificateId = certificateId; // the course's own certificate
      if (quizQuestionCount !== undefined) course.quizQuestionsPerAttempt = quizQuestionCount;
      if (coverImage !== undefined) course.coverImageUrl = `/lms/authoring/covers/${coverImage}`;
      if (status) course.status = status;
      return { ...course, certificateId: course.courseCertificateId, tenantCreatorId: 1 };
    },
  ],
  [
    "AUTHORING_MODULES",
    "POST",
    (c) => {
      const course = tenantCourse(c.params.courseId);
      if (!course) return fail(404, "Course not found");
      const b = c.body;
      const m = { id: ++nextId, order: b.order, title: b.title, type: b.type, duration: b.duration, content: b.content, status: "Active" as const };
      course.modules.push(m);
      return st(201, { ...m, courseId: course.id });
    },
  ],
  [
    "AUTHORING_MODULE",
    "PUT",
    (c) => {
      const course = tenantCourse(c.params.courseId);
      const m = course?.modules.find((x) => x.id === Number(c.params.moduleId));
      if (!course || !m) return fail(404, "Module not found");
      const { scormPackage: _s, removeScorm: _r, media: _m, ...rest } = c.body;
      Object.assign(m, rest);
      return { ...m, courseId: course.id };
    },
  ],
  [
    "AUTHORING_QUIZ",
    "POST",
    (c) => {
      const course = tenantCourse(c.params.courseId);
      if (!course) return fail(404, "Course not found");
      if (course.modules.length === 0) return fail(409, "Add at least one module first");
      const b = c.body;
      const target = course.modules.find((m) => m.id === b.moduleId);
      const q: TenantQuizQuestion = {
        ...b,
        id: ++nextId,
        courseId: course.id,
        course: course.name,
        moduleId: b.moduleId ?? null,
        module: target?.title ?? null,
        correctIndices: b.correctIndices ?? [b.correctIndex],
      };
      (quizzes[course.id] ??= []).push(q);
      return st(201, q);
    },
  ],
  [
    "AUTHORING_QUESTION",
    "PUT",
    (c) => {
      const course = tenantCourse(c.params.courseId);
      const q = quizzes[Number(c.params.courseId)]?.find((x) => x.id === Number(c.params.questionId));
      if (!course || !q) return fail(404, "Question not found");
      Object.assign(q, c.body);
      q.module = course.modules.find((m) => m.id === q.moduleId)?.title ?? null;
      return q;
    },
  ],
  [
    "COURSE",
    "GET",
    (c) =>
      courses.find((x) => x.id === Number(c.params.id)) ??
      fail(404, "Not found"),
  ],
  [
    "BATCHES",
    "GET",
    (c) =>
      page(
        batches
          .filter(
            (b) =>
              (!c.query.status || b.status === c.query.status) &&
              (!c.query.courseId || b.courseId === Number(c.query.courseId)),
          )
          .map(({ members: _m, ...b }) => b as Batch),
        c.query,
      ),
  ],
  [
    "BATCH_APPROVALS",
    "GET",
    (c) =>
      page(
        batches
          .filter(
            (b) =>
              (!c.query.status || b.status === c.query.status) &&
              (!c.query.courseId || b.courseId === Number(c.query.courseId)),
          )
          .map(({ members: _m, ...b }) => ({
            ...b,
            requestedAt: "2026-10-20T09:30:00Z",
            requestedBy: "Rahul Sharma",
            approvedAt: b.status === "pending_approval" ? null : "2026-10-21T10:15:00Z",
            approvedBy: b.status === "pending_approval" ? null : "Rahul Sharma",
          })),
        c.query,
      ),
  ],
  // the mock has no course waiting for approval
  [
    "COURSE_APPROVALS",
    "GET",
    (c) => ({ ...(page([], c.query) as object), counts: { pending: 0, approved: 0, rejected: 0 } }),
  ],
  // before "BATCH" ({batchId}), which would otherwise match "summary"
  [
    "BATCHES_SUMMARY",
    "GET",
    () => {
      const approval = batches; // the mock has no batch that skipped approval
      const count = (list: BatchDetail[], status: string) => list.filter((b) => b.status === status).length;
      const done = learning.filter((l) => l.status === "completed").length;
      return {
        totalBatches: batches.length,
        totalScheduled: count(batches, "scheduled"),
        totalLearners: new Set(batches.flatMap((b) => b.members.map((m) => m.userId))).size,
        completionRate: learning.length ? Math.round((1000 * done) / learning.length) / 10 : 0,
        totalApprovals: approval.length,
        totalPending: count(approval, "pending_approval"),
        totalApproved: count(approval, "scheduled"),
        totalRejected: count(approval, "rejected"),
      };
    },
  ],
  [
    "BATCHES",
    "POST",
    (c) => {
      const course = courses.find((x) => x.id === c.body.courseId);
      if (!course) return fail(404, "Course not found");
      if ("batchId" in c.body)
        return fail(422, "batchId is generated by the server");
      const batchId = crypto.randomUUID();
      const assigned = assignedMap(course.id);
      let ids: number[] = c.body.userIds ?? [];
      let skipped = 0;
      if (ids.length) {
        const clash = ids.filter((id) => assigned.has(id));
        if (clash.length)
          return st(409, { detail: "Some users are already assigned to this course.", userIds: clash });
      } else {
        const exclude: number[] = c.body.excludeUserIds ?? [];
        const pool = users.filter(
          (u) =>
            u.isActive &&
            (isAll(c.body.location) || u.location === c.body.location) &&
            (isAll(c.body.department) || u.department === c.body.department) &&
            !exclude.includes(u.id),
        );
        ids = pool.filter((u) => !assigned.has(u.id)).map((u) => u.id);
        skipped = pool.length - ids.length;
        if (!ids.length) return fail(422, "No eligible users for the selected filters");
      }
      batches = [
        {
          batchId,
          courseId: course.id,
          courseName: course.name,
          name: c.body.name,
          startDate: c.body.startDate,
          endDate: c.body.endDate,
          dueDate: c.body.dueDate ?? null,
          status: settings.batchApprovalRequired
            ? "pending_approval"
            : "scheduled",
          memberCount: ids.length,
          completedCount: 0,
          members: ids.map((id) => {
            const u = users.find((x) => x.id === id)!;
            return {
              userId: id,
              name: u.name,
              employeeCode: u.employeeCode,
              department: u.department ?? undefined,
              location: u.location ?? undefined,
              enrollmentStatus: "enrolled",
            };
          }),
        },
        ...batches,
      ];
      return st(201, { batchId, addedCount: ids.length, skippedCount: skipped });
    },
  ],
  [
    "BATCH_APPROVE",
    "POST",
    (c) => {
      const b = batches.find((x) => x.batchId === c.params.batchId);
      if (b) b.status = "scheduled";
      return st(204);
    },
  ],
  [
    "BATCH_REJECT",
    "POST",
    (c) => {
      const b = batches.find((x) => x.batchId === c.params.batchId);
      if (b) {
        b.status = "rejected";
        b.rejectionReason = String(c.body?.reason ?? "");
      }
      return st(204);
    },
  ],
  [
    "BATCH",
    "GET",
    (c) =>
      batches.find((x) => x.batchId === c.params.batchId) ??
      fail(404, "Not found"),
  ],
  // before "ENROLLMENT" ({id}), which would otherwise match "summary"
  [
    "ENROLLMENTS_SUMMARY",
    "GET",
    () => {
      const count = (status: string) => learning.filter((l) => l.status === status).length;
      return {
        totalEnrollments: learning.length,
        totalEnrolled: count("enrolled"),
        totalInProgress: count("in_progress"),
        totalCompleted: count("completed"),
      };
    },
  ],
  [
    "ENROLLMENTS",
    "GET",
    (c) =>
      page(
        learning.map((l) => ({
          id: l.enrollmentId,
          courseId: l.courseId,
          courseName: l.courseName,
          employeeName: "Rohit Das",
          status: l.status,
          progressPct: l.progressPct,
          isExpired: l.isExpired,
        })),
        c.query,
      ),
  ],
  [
    "MY_LEARNING_EXPORT",
    "GET",
    () => ({
      blobText: "course,status\nWorkplace Safety,in_progress\n",
      filename: "my-learning.xlsx",
    }),
  ],
  [
    "MY_LEARNING",
    "GET",
    (c) => {
      const tab = c.query.tab ?? "assigned";
      // As the API: a course is in exactly one bucket (completed wins over expired); "assigned" is every course.
      const bucket = (l: MyLearningItem) =>
        l.status === "completed"
          ? "completed"
          : l.isExpired
            ? "expired"
            : l.status === "in_progress"
              ? "in_progress"
              : "not_started";
      const count = (b: string) => learning.filter((l) => bucket(l) === b).length;
      const items = learning.filter((l) => tab === "assigned" || bucket(l) === tab);
      return {
        stats: {
          total: learning.length,
          notStarted: count("not_started"),
          completed: count("completed"),
          inProgress: count("in_progress"),
          expired: count("expired"),
          completionPct: Math.round((100 * count("completed")) / learning.length),
          hoursCompleted: 3,
        },
        items,
      };
    },
  ],
  [
    "CONTENT_LAUNCH",
    "POST",
    () => ({ playerUrl: "about:blank", expiresIn: 600 }),
  ],
  [
    "ENROLLMENT_PROGRESS",
    "GET",
    (c) => {
      const l = learning.find((x) => x.enrollmentId === Number(c.params.id));
      const mods = [...(courses.find((x) => x.id === l?.courseId)?.modules ?? [])].sort((a, b) => a.order - b.order);
      const courseModules = mods.map((m) => {
        const p = modProgress[modKey(c.params.id, m.id)];
        return {
          moduleId: m.id,
          order: m.order,
          title: m.title,
          type: m.type,
          status: p?.status ?? "not_started",
          videoPositionSeconds: p?.pos ?? null,
          completedAt: p?.completedAt ?? null,
        };
      });
      const resume = courseModules.find((m) => m.status === "in_progress") ?? courseModules.find((m) => m.status !== "completed") ?? courseModules[courseModules.length - 1];
      return {
        progressPct: l?.progressPct ?? 40,
        lessonStatus: "incomplete",
        lessonLocation: "2",
        courseModules,
        resumeModuleId: resume?.moduleId ?? null,
      };
    },
  ],
  [
    "MODULE_PROGRESS",
    "PUT",
    (c) => {
      const l = learning.find((x) => x.enrollmentId === Number(c.params.id));
      if (!l) return fail(404, "Enrollment not found");
      if (l.isExpired) return fail(403, "This enrollment has expired.");
      const mods = [...(courses.find((x) => x.id === l.courseId)?.modules ?? [])].sort((a, b) => a.order - b.order);
      const idx = mods.findIndex((m) => m.id === Number(c.params.moduleId));
      if (idx < 0) return fail(404, "Module not found");
      const m = mods[idx];
      const key = modKey(c.params.id, m.id);
      const cur = modProgress[key];
      const action = c.body.action;
      if (!["start", "save", "complete"].includes(action)) return fail(422, "Invalid action");
      if (action === "complete" && m.type === "scorm") return fail(409, "SCORM modules are completed by the content itself");
      if (action === "save" && m.type !== "video") return fail(409, "Position can only be saved for video modules");
      const next: { status: ModStatus; pos: number | null; completedAt: string | null } = cur ?? { status: "in_progress", pos: null, completedAt: null };
      if (typeof c.body.videoPositionSeconds === "number") next.pos = c.body.videoPositionSeconds;
      if (action === "complete" && !next.completedAt) {
        next.status = "completed";
        next.completedAt = "2026-10-13T08:15:00Z";
      }
      modProgress[key] = next;
      const done = mods.filter((x) => modProgress[modKey(c.params.id, x.id)]?.status === "completed").length;
      const allDone = done === mods.length;
      const pct = Math.round((100 * done) / mods.length);
      l.progressPct = allDone && courses.find((x) => x.id === l.courseId)?.passScore != null ? Math.min(pct, 99) : pct;
      if (l.status === "enrolled") l.status = "in_progress";
      return {
        moduleId: m.id,
        status: next.status,
        videoPositionSeconds: next.pos,
        completedAt: next.completedAt,
        enrollment: { status: l.status, progressPct: l.progressPct },
        nextModuleId: action === "complete" ? (mods[idx + 1]?.id ?? null) : null,
        allModulesCompleted: allDone,
      };
    },
  ],
  [
    "MODULE_CONTENT",
    "GET",
    (c) => {
      const l = learning.find((x) => x.enrollmentId === Number(c.params.id));
      const m = courses.find((x) => x.id === l?.courseId)?.modules.find((x) => x.id === Number(c.params.moduleId));
      if (!l || !m) return fail(404, "Module not found");
      if (l.isExpired) return fail(403, "This enrollment has expired.");
      const p = modProgress[modKey(c.params.id, m.id)];
      return {
        id: m.id,
        order: m.order,
        title: m.title,
        type: m.type,
        duration: m.duration != null ? String(m.duration) : null,
        content: `<p>Content of ${m.title}</p>`,
        mediaUrl: m.type === "video" ? "/course-modules/media/sample.mp4" : null,
        hasScorm: m.type === "scorm",
        status: p?.status ?? "not_started",
        videoPositionSeconds: p?.pos ?? null,
      };
    },
  ],
  [
    "ENROLLMENT_QUIZ_SUBMIT",
    "POST",
    (c) => {
      const n = Object.keys(c.body.answers).length;
      return {
        scorePct: n >= 2 ? 100 : 50,
        scoredMarks: n >= 2 ? 2 : 1,
        totalMarks: 2,
        passScore: 70,
        passed: n >= 2,
        certificateId: n >= 2 ? 5 : null,
      };
    },
  ],
  [
    "ENROLLMENT_QUIZ",
    "GET",
    () => ({
      passScore: 70,
      questions: [
        {
          id: 1,
          text: "Which extinguisher suits an electrical fire?",
          options: ["Water", "CO2", "Foam"],
        },
        {
          id: 2,
          text: "Select all valid exits.",
          multiple: true,
          options: ["Main door", "Lift", "Fire exit"],
        },
      ],
    }),
  ],
  ["ENROLLMENT_FEEDBACK", "POST", () => st(204)],
  [
    "ENROLLMENT",
    "GET",
    (c) => {
      const l = learning.find((x) => x.enrollmentId === Number(c.params.id));
      return l
        ? {
            id: l.enrollmentId,
            courseId: l.courseId,
            courseName: l.courseName,
            status: l.status,
            progressPct: l.progressPct,
            isExpired: l.isExpired,
            canReview: l.canReview,
            endDate: l.endDate,
            certificateId: l.certificateId ?? null,
          }
        : fail(404, "Not found");
    },
  ],
  [
    "CERTIFICATE_DETAIL",
    "GET",
    () => ({
      number: "SAGARSOFT-0001-202610-000005",
      learnerName: "Meera Iyer",
      courseName: "Applied Artificial Intelligence Literacy and Enablement for the Workplace",
      score: 70,
      issuedAt: "2026-10-05T10:00:00Z",
      validUntil: "2028-10-05",
      logo: null,
      backgroundImage: null,
      colors: ["#5C2D91", "#7B3FA0", "#F5F4F8"],
      titleText: "CERTIFICATE OF COMPLETION",
      introText: "This is to certify that",
      showPassScore: true,
      signers: [{ title: "Sagarsoft", name: "" }],
    }),
  ],
];

// Compiled on first request, not at import: the api modules that own the paths import the client, which imports this file.
let compiledTable: ReturnType<typeof compileTable> | null = null;
const compileTable = (ROUTES: Record<RouteKey, string>) => table.map(([key, method, handler]) => {
  const names: string[] = [];
  const re = new RegExp(
    "^" +
      ROUTES[key]
        .replace(/[.*+?^$()|[\]\\]/g, "\\$&")
        .replace(/\{(\w+)\}/g, (_m, n: string) => {
          names.push(n);
          return "([^/]+)";
        }) +
      "$",
  );
  return { method, re, names, handler };
});

export async function mockTransport(init: MockInit): Promise<MockResult> {
  await new Promise((r) => setTimeout(r, 120));
  const { ROUTES } = await import("../paths");
  const pathname = init.path.split("?")[0];
  if (
    !sessionUser &&
    pathname !== ROUTES.AUTH_LOGIN &&
    pathname !== ROUTES.AUTH_SSO_CONFIG &&
    pathname !== ROUTES.AUTH_REFRESH &&
    pathname !== ROUTES.HEALTH
  ) {
    return { status: 401, data: { detail: "Not authenticated" } };
  }
  compiledTable ??= compileTable(ROUTES);
  for (const m of compiledTable) {
    if (m.method !== init.method) continue;
    const match = m.re.exec(pathname);
    if (!match) continue;
    const params = Object.fromEntries(
      m.names.map((n, i) => [n, decodeURIComponent(match[i + 1])]),
    );
    const query = Object.fromEntries(
      Object.entries(init.query ?? {})
        .filter(([, v]) => v !== undefined && v !== null && v !== "")
        .map(([k, v]) => [k, String(v)]),
    );
    const result = (await m.handler({
      params,
      query,
      body: init.body ?? {},
      form: init.form,
    })) as any;
    if (result && result.blobText !== undefined)
      return {
        status: 200,
        data: null,
        blob: new Blob([result.blobText], {
          type: result.filename?.endsWith(".pdf")
            ? "application/pdf"
            : "text/csv",
        }),
        filename: result.filename,
      };
    if (result && result.httpStatus !== undefined)
      return { status: result.httpStatus, data: result.data ?? null };
    return { status: 200, data: result };
  }
  return {
    status: 404,
    data: { detail: `No mock for ${init.method} ${pathname}` },
  };
}
