import { BookOpen, Layers, Tag } from "lucide-react";
import type { CourseDetail } from "../../../api/types";

/** Header card above the Modules / Quiz Questions lists: the selected course's category, its name and how many items it has. */
export function CourseSummary({
  course,
  count,
  noun,
}: {
  course: CourseDetail | undefined;
  count: number;
  noun: string;
}) {
  const items = [
    {
      label: "Category",
      value: course ? course.category : "All categories",
      icon: <Tag size={16} />,
      grow: 2,
      tint: "var(--shell-tint-100)",
      color: "var(--shell-primary-light)",
    },
    {
      label: "Course",
      value: course ? course.name : "All courses",
      icon: <BookOpen size={16} />,
      grow: 4,
      tint: "var(--tone-e8f0fe)",
      color: "var(--tone-2563eb)",
    },
    {
      label: `${noun}s`,
      value: String(count),
      icon: <Layers size={16} />,
      grow: 1.2,
      tint: "var(--tone-e7f7ee)",
      color: "var(--tone-16a34a)",
    },
  ];
  return (
    <div
      className="course-summary d-flex align-items-stretch mb-3 flex-shrink-0"
      style={{
        borderRadius: 16,
        background: "var(--shell-tint-50)",
        border: "1px solid var(--shell-line-150)",
        boxShadow:
          "0 2px 8px color-mix(in srgb, var(--shell-primary) 6%, transparent)",
        overflow: "hidden",
      }}
    >
      {items.map((it, i) => (
        <div
          key={it.label}
          className="d-flex align-items-center gap-3"
          style={{
            flex: `${it.grow} 1 0`,
            minWidth: 0,
            padding: "10px 18px",
            borderLeft: i ? "1px solid var(--shell-line-100)" : undefined,
          }}
        >
          <div
            className="d-flex align-items-center justify-content-center flex-shrink-0"
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: it.tint,
              color: it.color,
            }}
            aria-hidden="true"
          >
            {it.icon}
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 10,
                letterSpacing: 0.5,
                textTransform: "uppercase",
                color: "var(--shell-text-400)",
                fontWeight: 600,
              }}
            >
              {it.label}
            </div>
            <div
              className="fw-bold text-truncate"
              style={{
                fontSize: 14,
                lineHeight: 1.3,
                color: "var(--shell-text-900)",
              }}
            >
              {it.value}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
