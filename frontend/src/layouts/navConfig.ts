import type { LucideIcon } from "lucide-react";
import {
  BadgeCheck,
  BookOpen,
  CalendarDays,
  ChartNoAxesGantt,
  ClipboardCheck,
  ClipboardList,
  Compass,
  FileCheck2,
  FileText,
  FolderCheck,
  FolderTree,
  History,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  LibraryBig,
  ListChecks,
  MailOpen,
  Megaphone,
  BellRing,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  Table2,
} from "lucide-react";
import { P } from "../auth/privileges";
import { CALENDAR_ENABLED } from "../features/flags";

export interface NavItem {
  path: string;
  label: string;
  subtitle: string;
  privilege: string;
  /** further privileges that also open the item */
  anyOf?: string[];
  icon: LucideIcon;
  /** built, but not in the menu yet (features/flags.ts) */
  hidden?: boolean;
}
export interface NavGroup {
  label?: string;
  items: NavItem[];
}

/**
 * Menu and route table. Order and group labels follow specs/look-and-feel.md section 3 (the source LMS sidebar):
 * Dashboard, Self-Service, Learning Management, Policies, Reports, Administration.
 * Visibility is cosmetic; the backend enforces everything.
 */
export const NAV: NavGroup[] = [
  {
    items: [
      {
        path: "/",
        label: "Dashboard",
        subtitle: "Quick access to your learning and reports",
        privilege: P.dashboard,
        icon: LayoutDashboard,
      },
    ],
  },
  {
    label: "Self-Service",
    items: [
      {
        path: "/my-learning",
        label: "My Learning",
        subtitle:
          "Complete your mandatory training, track progress and download certificates",
        privilege: P.learningView,
        icon: GraduationCap,
      },
      {
        path: "/my-training-history",
        label: "My Training History",
        subtitle: "Your own trainings, certificates and policy acknowledgements over your time here",
        privilege: P.trainingHistoryView,
        icon: History,
      },
      {
        path: "/calendar",
        label: "Calendar",
        subtitle: "Training sessions, live classes, examinations and deadlines, in your time zone",
        privilege: P.calendarView,
        anyOf: [P.calendarManage],
        icon: CalendarDays,
        hidden: !CALENDAR_ENABLED,
      },
      {
        path: "/course-catalog",
        label: "Course Catalog",
        subtitle: "Search published courses by title, code, instructor or keyword",
        privilege: P.catalogView,
        icon: Compass,
      },
      {
        path: "/hr-policies",
        label: "General Documents",
        subtitle:
          "Published Policies Applicable to You — Mandatory Policies Require Acknowledgement",
        privilege: P.policyAck,
        icon: FileCheck2,
      },
    ],
  },
  {
    label: "Learning Management",
    items: [
      {
        path: "/course-admin",
        label: "Course Schedule",
        subtitle: "Batches, approvals, enrollments and settings",
        privilege: P.batchManage,
        icon: LibraryBig,
      },
      {
        path: "/course-requests",
        label: "Course Requests",
        subtitle: "Employees asking to be enrolled",
        privilege: P.requestApprove,
        anyOf: [P.batchManage],
        icon: Inbox,
      },
      {
        path: "/course-content",
        label: "Course Content",
        subtitle: "Edit Courses, Modules & Quiz Questions",
        privilege: P.contentView,
        icon: FileText,
      },
      {
        path: "/approvals",
        label: "Approvals",
        subtitle: "New courses are published once they are approved",
        privilege: P.courseApprove,
        // authors follow their own requests here
        anyOf: [P.contentView],
        icon: BadgeCheck,
      },
      {
        path: "/course-announcements",
        label: "Announcements",
        subtitle: "Post announcements to the learners of a course",
        privilege: P.announcementManage,
        icon: Megaphone,
      },
    ],
  },
  {
    label: "Policies",
    items: [
      {
        path: "/hr-policy-admin",
        label: "Policy Creation",
        subtitle: "Manage General Policy Documents, Versions, and Status",
        privilege: P.policyAdmin,
        anyOf: [P.policyApprove],
        icon: FolderCheck,
      },
    ],
  },
  {
    label: "Reports",
    items: [
      {
        path: "/reports/completion",
        label: "Learning Progress Report",
        subtitle:
          "Employee course progress, completion status and certificates",
        privilege: P.reportCompletion,
        icon: ClipboardCheck,
      },
      {
        path: "/reports/group-training",
        label: "Location-Wise Training",
        subtitle: "Training participation by location",
        privilege: P.reportGroup,
        icon: Table2,
      },
      {
        path: "/reports/category-participation",
        label: "Category-Wise Participation",
        subtitle: "Participation by course category",
        privilege: P.reportCategory,
        icon: ChartNoAxesGantt,
      },
      {
        path: "/reports/feedback",
        label: "Training Feedback",
        subtitle: "Learner ratings and comments",
        privilege: P.reportFeedback,
        icon: ClipboardList,
      },
      {
        path: "/reports/employee-history",
        label: "Employee Training History",
        subtitle:
          "Every employee's learning record over their tenure: view, track and export it",
        privilege: P.reportEmployeeHistory,
        icon: History,
      },
      {
        path: "/reports/hr-policy",
        label: "Policy Dashboard",
        subtitle:
          "Compliance Overview Across All Published General Policy Documents",
        privilege: P.policyDashboard,
        icon: FileCheck2,
      },
    ],
  },
  {
    label: "Administration",
    items: [
      {
        path: "/admin",
        label: "Admin Panel",
        subtitle: "Manage users, email, branding and certificates",
        privilege: P.userManage,
        icon: SlidersHorizontal,
      },
      {
        path: "/admin/roles-privileges",
        label: "Roles & Privileges",
        subtitle: "Choose what each role can do in Sagarsoft",
        privilege: P.roleManage,
        icon: ShieldCheck,
      },
      {
        path: "/admin/notification-settings",
        label: "Notification Settings",
        subtitle: "What is sent, under the bell or by e-mail, to whom and when",
        privilege: P.templateManage,
        icon: MailOpen,
      },
      {
        path: "/admin/notification-log",
        label: "Notification Log",
        subtitle: "Every notification sent: recipient, type, date and delivery status",
        privilege: P.logView,
        icon: ListChecks,
      },
      {
        path: "/admin/course-categories",
        label: "Course Categories",
        subtitle: "Categories, grades and bands for courses",
        privilege: P.categoryManage,
        icon: FolderTree,
      },
      {
        path: "/admin/audit-log",
        label: "Audit Log",
        subtitle: "What was done, by whom and when",
        privilege: P.auditLogView,
        icon: ScrollText,
      },
    ],
  },
];

/** Menu icons for pages that are not menu items. */
export const EXTRA_TITLES: {
  prefix: string;
  suffix?: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
}[] = [
  {
    prefix: "/reports/employee-history/",
    title: "Employee Training Record",
    subtitle: "Profile, trainings, certificates and policy acknowledgements of one employee",
    icon: History,
  },
  {
    prefix: "/reports/training-participation",
    title: "Training Participation",
    subtitle:
      "Completed and pending employees by category, department or location",
    icon: Table2,
  },
  {
    prefix: "/my-learning/",
    suffix: "/feedback",
    title: "Training Feedback",
    subtitle: "Tell us how the training went",
    icon: ClipboardList,
  },
  {
    prefix: "/my-learning/",
    title: "Course",
    subtitle: "Learn, take the assessment and get your certificate",
    icon: BookOpen,
  },
  {
    prefix: "/reports/hr-policy/employee-status",
    title: "Policy-Wise Employee Status",
    subtitle: "Compliance Status per Published Policy Version",
    icon: FileCheck2,
  },
  {
    prefix: "/reports/hr-policy/viewed",
    title: "Viewed Employees",
    subtitle: "Employees Who Have Opened the Selected Policy",
    icon: FileCheck2,
  },
  {
    prefix: "/reports/hr-policy/pending",
    title: "Pending Employees",
    subtitle: "Employees Who Have Not Yet Acknowledged the Selected Policy",
    icon: FileCheck2,
  },
  {
    prefix: "/reports/hr-policy/departments",
    title: "Department-Wise Compliance",
    subtitle: "Compliance Breakdown by Department for the Selected Policy",
    icon: FileCheck2,
  },
  {
    prefix: "/reports/hr-policy/version-history",
    title: "Policy Version History",
    subtitle: "Upload, Approval & Publish Timeline Across All Versions",
    icon: FileCheck2,
  },
  {
    prefix: "/hr-policy-admin/",
    title: "Edit General Policy Document",
    subtitle: "Details, versions and review",
    icon: FolderCheck,
  },
  {
    prefix: "/notifications",
    title: "My Notifications",
    subtitle: "Everything sent to you in the app: enrollments, reminders, announcements and more",
    icon: BellRing,
  },
  { prefix: "/403", title: "Access Denied", subtitle: "", icon: ShieldCheck },
];

export const allItems = () => NAV.flatMap((g) => g.items).filter((i) => !i.hidden);

/** The most specific menu item for a pathname. */
export function matchItem(pathname: string): NavItem | undefined {
  return allItems()
    .filter((i) =>
      i.path === "/"
        ? pathname === "/"
        : pathname === i.path || pathname.startsWith(i.path + "/"),
    )
    .sort((a, b) => b.path.length - a.path.length)[0];
}

const allowed = (i: NavItem, has: (p: string) => boolean) =>
  !i.hidden && (has(i.privilege) || !!i.anyOf?.some(has));

export function visibleGroups(has: (p: string) => boolean): NavGroup[] {
  return NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => allowed(i, has)),
  })).filter((g) => g.items.length > 0);
}

export function firstAllowedPath(has: (p: string) => boolean): string | null {
  return allItems().find((i) => allowed(i, has))?.path ?? null;
}

export function titleFor(pathname: string): {
  title: string;
  subtitle: string;
  icon?: LucideIcon;
} {
  const extra = EXTRA_TITLES.find(
    (e) =>
      pathname.startsWith(e.prefix) &&
      (!e.suffix || pathname.endsWith(e.suffix)),
  );
  if (extra) return { title: extra.title, subtitle: extra.subtitle, icon: extra.icon };
  const item = matchItem(pathname);
  return item
    ? { title: item.label, subtitle: item.subtitle, icon: item.icon }
    : { title: "LMS", subtitle: "" };
}
