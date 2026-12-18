"""The notification types: what each one is, its placeholders, and its built-in defaults (texts, channels, recipients,
reminder intervals). Pure data, no database. Changes are stored per type in notification_templates and
overlay these defaults (config.py)."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from ...core.enums import NotificationEvent as E, RecipientGroup as G

Trigger = Literal["automatic", "scheduled", "manual"]

MAX_REMINDERS = 5  # reminder intervals per type
MAX_REMINDER_DAYS = 90


@dataclass(frozen=True)
class EventSpec:
    event: E
    name: str
    description: str
    trigger: Trigger
    placeholders: tuple[str, ...]
    subject: str  # e-mail subject
    body_html: str  # e-mail body
    inapp_title: str
    inapp_body: str
    recipient_groups: tuple[G, ...]  # who receives it by default
    allowed_groups: tuple[G, ...]  # who may be chosen
    # one message per recipient for the whole event (an announcement), instead of one per learner it concerns
    broadcast: bool = False
    reminder_days: tuple[int, ...] | None = None  # None: not a reminder, so there is no interval to set
    email_enabled: bool = True
    inapp_enabled: bool = True

    @property
    def supports_reminders(self) -> bool:
        return self.reminder_days is not None


@dataclass(frozen=True)
class GroupSpec:
    group: G
    name: str
    description: str
    copy_reason: str  # "... You receive it as <copy_reason>."


GROUPS: dict[G, GroupSpec] = {
    g.group: g
    for g in (
        GroupSpec(G.LEARNER, "Learner", "The learner the notification is about", "the learner"),
        GroupSpec(G.REPORTING_MANAGER, "Reporting manager", "The learner's reporting manager, as a copy", "their reporting manager"),
        GroupSpec(G.ADMIN, "Administrators", "Every active admin, as a copy", "an administrator"),
        GroupSpec(G.HR, "HR", "Every active HR user, as a copy", "HR"),
    )
}

_PERSONAL = ("recipient_name", "learner_name", "company_name", "course_name")  # one message per learner
_BROADCAST = ("recipient_name", "company_name", "course_name")  # the same message for everyone
_COPY_GROUPS = (G.LEARNER, G.REPORTING_MANAGER)
_ALL_GROUPS = (G.LEARNER, G.REPORTING_MANAGER, G.ADMIN, G.HR)
# a calendar event: every time is written in the recipient learner's own time zone
_CALENDAR = _PERSONAL + (
    "event_title", "event_type", "event_time", "event_details", "batch_name", "location", "meeting_link", "changed_by",
)

# Building blocks of the default e-mail bodies (the branded frame around them is layout.py). Inline styles only: mail
# programs drop <style> blocks. Neutral greys, so they suit any brand colour.
_LINE = "border-top:1px solid #e6e8ef;"
_TH = "text-align:left;vertical-align:top;padding:10px 16px;width:36%;font-size:13px;font-weight:600;color:#6b7080;"
_TD = "text-align:left;vertical-align:top;padding:10px 16px;font-size:14px;color:#1f2330;"
_PANEL = (
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
    'style="margin:20px 0;background:#f6f7fb;border:1px solid #e6e8ef;border-radius:8px;border-collapse:separate">'
)


def _details(*rows: tuple[str, str]) -> str:
    """A panel of label / value rows: the course, batch, dates..."""
    cells = "".join(
        f'<tr><th style="{_TH}{_LINE if i else ""}">{label}</th><td style="{_TD}{_LINE if i else ""}">{value}</td></tr>'
        for i, (label, value) in enumerate(rows)
    )
    return f"{_PANEL}{cells}</table>"


def _callout(inner: str) -> str:
    """A highlighted box: an announcement, a reason."""
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0">'
        '<tr><td style="padding:16px 20px;background:#f6f7fb;border-left:4px solid #b9bfcf;border-radius:4px;'
        f'font-size:14px;line-height:1.6;color:#1f2330">{inner}</td></tr></table>'
    )


_MUTED = '<p style="font-size:13px;color:#6b7080">'
_EVENT_ROWS = (("Event", "<b>{{ event_title }}</b>"), ("Type", "{{ event_type }}"), ("Course", "{{ course_name }}"))

SPECS: dict[E, EventSpec] = {
    s.event: s
    for s in (
        EventSpec(
            E.COURSE_ENROLLED, "Course Enrollment",
            "When a learner is enrolled in a course: a batch is created, or approved when batches need approval.",
            "automatic", _PERSONAL + ("batch_name", "start_date", "end_date", "due_date"),
            "You are enrolled in {{ course_name }}",
            "<p>Hello {{ learner_name }},</p><p>Welcome aboard! You have been enrolled in <b>{{ course_name }}</b>.</p>"
            + _details(
                ("Course", "<b>{{ course_name }}</b>"), ("Batch", "{{ batch_name }}"), ("Starts", "{{ start_date }}"),
                ("Ends", "{{ end_date }}"), ("Complete by", "<b>{{ due_date }}</b>"),
            )
            + "<p>Please complete the course by <b>{{ due_date }}</b>. We wish you a great learning experience.</p>",
            "Enrolled in {{ course_name }}",
            "You have been enrolled in {{ course_name }} ({{ batch_name }}). It runs from {{ start_date }} to {{ end_date }}; "
            "please complete it by {{ due_date }}.",
            (G.LEARNER,), _COPY_GROUPS,
        ),
        EventSpec(
            E.CLASS_UPCOMING, "Upcoming Class",
            "Before a batch starts, on each of the reminder days.",
            "scheduled", _PERSONAL + ("batch_name", "start_date", "end_date", "days_left", "when"),
            "{{ course_name }} starts {{ when }}",
            "<p>Hello {{ learner_name }},</p><p>Your course <b>{{ course_name }}</b> starts <b>{{ when }}</b>.</p>"
            + _details(
                ("Course", "<b>{{ course_name }}</b>"), ("Batch", "{{ batch_name }}"), ("Starts", "<b>{{ start_date }}</b>"),
                ("Ends", "{{ end_date }}"),
            )
            + "<p>Get ready to begin, and see you in class.</p>",
            "{{ course_name }} starts {{ when }}",
            "{{ batch_name }} starts on {{ start_date }} and runs until {{ end_date }}.",
            (G.LEARNER,), _COPY_GROUPS, reminder_days=(3, 1),
        ),
        EventSpec(
            E.ASSESSMENT_DEADLINE, "Assessment Deadline",
            "Before the due date of a course with an assessment the learner has not passed yet, on each of the reminder days.",
            "scheduled", _PERSONAL + ("batch_name", "due_date", "days_left", "when"),
            "Assessment due {{ when }}: {{ course_name }}",
            "<p>Hello {{ learner_name }},</p><p>The assessment of <b>{{ course_name }}</b> is due <b>{{ when }}</b> "
            "and you have not passed it yet.</p>"
            + _details(
                ("Course", "<b>{{ course_name }}</b>"), ("Batch", "{{ batch_name }}"), ("Due date", "<b>{{ due_date }}</b>"),
            )
            + "<p>Please complete it before the deadline.</p>",
            "Assessment due {{ when }}",
            "The assessment of {{ course_name }} is due on {{ due_date }}. Please complete it before the deadline.",
            (G.LEARNER,), _COPY_GROUPS, reminder_days=(7, 3, 1),
        ),
        EventSpec(
            E.ASSIGNMENT_SUBMITTED, "Assignment Submission",
            "When a learner submits a course assessment, with the score and the result.",
            "automatic", _PERSONAL + ("score", "pass_score", "result", "attempt_no", "submitted_on"),
            "Assessment submitted: {{ course_name }}",
            "<p>Hello {{ learner_name }},</p><p>Your assessment for <b>{{ course_name }}</b> has been submitted. "
            "Here is your result:</p>"
            + _details(
                ("Course", "<b>{{ course_name }}</b>"), ("Submitted on", "{{ submitted_on }}"), ("Attempt", "{{ attempt_no }}"),
                ("Score", "<b>{{ score }}</b>"), ("Pass mark", "{{ pass_score }}"), ("Result", "<b>{{ result }}</b>"),
            ),
            "Assessment submitted: {{ result }}",
            "{{ course_name }}: you scored {{ score }} (pass mark {{ pass_score }}) on attempt {{ attempt_no }}.",
            (G.LEARNER,), _ALL_GROUPS,
        ),
        EventSpec(
            E.COURSE_ANNOUNCEMENT, "Announcement",
            "When an announcement is posted: to everyone, to some roles, departments or locations, to the learners of a "
            "course or one of its batches, or to chosen people.",
            "manual", _BROADCAST + ("audience_name", "announcement_title", "announcement_message", "priority_tag", "posted_by", "posted_on"),
            "{{ course_name }}: {{ priority_tag }}{{ announcement_title }}",
            "<p>Hello {{ recipient_name }},</p><p>A new announcement was posted for <b>{{ audience_name }}</b>:</p>"
            + _callout(
                '<p style="margin:0 0 8px;font-size:16px;font-weight:600">{{ priority_tag }}{{ announcement_title }}</p>'
                '<p style="margin:0">{{ announcement_message }}</p>'
            )
            + _MUTED + "Posted by {{ posted_by }} on {{ posted_on }}</p>",
            "{{ priority_tag }}{{ announcement_title }}",
            "{{ course_name }}: {{ announcement_message }}",
            (G.LEARNER,), _COPY_GROUPS, broadcast=True,
        ),
        EventSpec(
            E.COURSE_UPDATED, "Course Update",
            "When a course is changed: a module is added or edited, or the course details. Learners still taking it are "
            "told at most once a day per course.",
            "automatic", _BROADCAST + ("update_summary", "updated_on"),
            "{{ course_name }} was updated",
            "<p>Hello {{ recipient_name }},</p><p>The course <b>{{ course_name }}</b> has been updated.</p>"
            + _details(
                ("Course", "<b>{{ course_name }}</b>"), ("What changed", "{{ update_summary }}"), ("Updated on", "{{ updated_on }}"),
            )
            + "<p>Take a look at what is new.</p>",
            "{{ course_name }} was updated",
            "{{ update_summary }}.",
            (G.LEARNER,), (G.LEARNER,), broadcast=True,
        ),
        EventSpec(
            E.CERTIFICATE_ISSUED, "Certificate Issued",
            "When a learner completes a course and their certificate is issued.",
            "automatic", _PERSONAL + ("completed_on", "certificate_number", "valid_until"),
            "Certificate issued: {{ course_name }}",
            "<p>Hello {{ learner_name }},</p><p><b>Congratulations!</b> You have completed <b>{{ course_name }}</b> "
            "and your certificate has been issued.</p>"
            + _details(
                ("Course", "<b>{{ course_name }}</b>"), ("Completed on", "{{ completed_on }}"),
                ("Certificate number", "{{ certificate_number }}"),
            )
            + "<p>Well done, and keep learning!</p>",
            "Certificate issued: {{ course_name }}",
            "Congratulations on completing {{ course_name }}. Your certificate number is {{ certificate_number }}.",
            (G.LEARNER,), _ALL_GROUPS,
        ),
        EventSpec(
            E.TRAINING_REMINDER, "Training Reminder",
            "Sent from the reports to learners whose training is still pending.",
            "manual", _PERSONAL + ("due_date", "end_date"),
            "Reminder: {{ course_name }}",
            "<p>Hello {{ learner_name }},</p><p>Your training <b>{{ course_name }}</b> is still pending.</p>"
            + _details(
                ("Course", "<b>{{ course_name }}</b>"), ("Complete by", "<b>{{ due_date }}</b>"), ("Course ends", "{{ end_date }}"),
            )
            + "<p>Please complete it before the due date.</p>",
            "Reminder: {{ course_name }}",
            "Your training {{ course_name }} is still pending. Please complete it by {{ due_date }}.",
            (G.LEARNER,), _COPY_GROUPS,
        ),
        EventSpec(
            E.CALENDAR_EVENT_SCHEDULED, "Calendar Event Scheduled",
            "When a training session, live class, examination or assignment deadline is added to the calendar of a course "
            "or batch.",
            "automatic", _CALENDAR,
            "Scheduled: {{ event_title }} ({{ course_name }})",
            "<p>Hello {{ learner_name }},</p><p>A new {{ event_type }} has been added to your calendar for "
            "<b>{{ course_name }}</b>.</p>"
            + _details(*_EVENT_ROWS, ("When", "<b>{{ event_time }}</b>"))
            + "<p>{{ event_details }}</p>",
            "Scheduled: {{ event_title }}",
            "{{ course_name }}: {{ event_time }}",
            (G.LEARNER,), _COPY_GROUPS,
        ),
        EventSpec(
            E.CALENDAR_EVENT_RESCHEDULED, "Calendar Event Rescheduled",
            "When a calendar event moves to another time. The learners' calendars show the new time at once.",
            "automatic", _CALENDAR + ("previous_time",),
            "Rescheduled: {{ event_title }}",
            "<p>Hello {{ learner_name }},</p><p><b>{{ event_title }}</b> has been moved to a new time.</p>"
            + _details(
                *_EVENT_ROWS, ("New time", "<b>{{ event_time }}</b>"),
                ("Previous time", '<span style="color:#8a8f9e;text-decoration:line-through">{{ previous_time }}</span>'),
            )
            + "<p>{{ event_details }}</p>",
            "Rescheduled: {{ event_title }}",
            "{{ course_name }}: now {{ event_time }} (was {{ previous_time }}).",
            (G.LEARNER,), _COPY_GROUPS,
        ),
        EventSpec(
            E.CALENDAR_EVENT_UPDATED, "Calendar Event Updated",
            "When the details of a calendar event change but its time stays the same: the title, place, meeting link or "
            "description.",
            "automatic", _CALENDAR + ("changes",),
            "Updated: {{ event_title }}",
            "<p>Hello {{ learner_name }},</p><p>The details of <b>{{ event_title }}</b> have changed. "
            "The time stays the same.</p>"
            + _details(*_EVENT_ROWS, ("When", "<b>{{ event_time }}</b>"), ("What changed", "{{ changes }}"))
            + "<p>{{ event_details }}</p>",
            "Updated: {{ event_title }}",
            "{{ course_name }}, {{ event_time }}: {{ changes }} changed.",
            (G.LEARNER,), _COPY_GROUPS,
        ),
        EventSpec(
            E.CALENDAR_EVENT_CANCELLED, "Calendar Event Cancelled",
            "When a calendar event is cancelled. It stays on the learners' calendars, marked as cancelled.",
            "automatic", _CALENDAR + ("cancel_reason",),
            "Cancelled: {{ event_title }}",
            "<p>Hello {{ learner_name }},</p><p><b>{{ event_title }}</b> has been cancelled.</p>"
            + _details(
                *_EVENT_ROWS, ("Was scheduled for", '<span style="text-decoration:line-through">{{ event_time }}</span>'),
            )
            + "<p>{{ cancel_reason }}</p>",
            "Cancelled: {{ event_title }}",
            "{{ course_name }}, {{ event_time }}. {{ cancel_reason }}",
            (G.LEARNER,), _COPY_GROUPS,
        ),
    )
}

# What the preview renders with (the saved brand name replaces company_name).
SAMPLE: dict[str, str] = {
    "recipient_name": "Asha Rao", "learner_name": "Asha Rao", "company_name": "Sagarsoft",
    "course_name": "Workplace Safety Essentials", "batch_name": "Batch A - October", "start_date": "01 Oct 2026",
    "end_date": "31 Oct 2026", "due_date": "25 Oct 2026", "days_left": "3", "when": "in 3 days", "score": "80%",
    "pass_score": "70%", "result": "Passed", "attempt_no": "1", "submitted_on": "09 Oct 2026",
    "audience_name": "Workplace Safety Essentials", "priority_tag": "", "announcement_title": "Live session moved to Friday",
    "announcement_message": "The live session moves to Friday at 3 pm.\nThe meeting link stays the same.",
    "posted_by": "Training Team", "posted_on": "05 Oct 2026", "update_summary": "New module added: Fire Safety Basics",
    "updated_on": "05 Oct 2026", "completed_on": "09 Oct 2026", "certificate_number": "SAGARSOFT-0001-202610-000042",
    "valid_until": "09 Oct 2027",
    "event_title": "Fire drill walkthrough", "event_type": "live class",
    "event_time": "Fri, 09 Oct 2026, 15:00 - 16:00 IST", "previous_time": "Thu, 08 Oct 2026, 15:00 - 16:00 IST",
    "event_details": "Where: Training Room 4\nJoin online: https://meet.example.com/fire-drill",
    "location": "Training Room 4", "meeting_link": "https://meet.example.com/fire-drill", "changed_by": "Training Team",
    "changes": "the place", "cancel_reason": "Reason: the trainer is unwell. A new date will follow.",
}


def spec(event: E | str) -> EventSpec | None:
    """The type's spec, or None for a key that is not a notification type (e.g. a retired template row)."""
    try:
        return SPECS[E(event)]
    except ValueError:
        return None


def when_text(days_left: int) -> str:
    """'today', 'tomorrow' or 'in N days' - the {{ when }} of a reminder."""
    return "today" if days_left <= 0 else "tomorrow" if days_left == 1 else f"in {days_left} days"


def reminder_bucket(days_left: int, reminder_days) -> int | None:
    """Which reminder a date `days_left` days away is due for: the smallest interval that is >= days_left. None when it is
    further away than every interval, or already past. A scheduler that missed a day therefore still sends the next
    reminder (never two at once), and each interval is sent once (its dedupe key holds the interval)."""
    if days_left < 0:
        return None
    due = [d for d in reminder_days if d >= days_left]
    return min(due) if due else None
