"""Notifications: in-app (the bell) and e-mail, for every notification type in catalog.py.

    catalog.py     the types: placeholders, built-in texts and defaults (channels, recipients, reminder days)
    config.py      a type's configuration for a tenant (its saved row over the defaults)
    render.py      sandboxed {{ placeholder }} rendering and template validation
    events.py      one function per event; the services call these where the event happens
    dispatcher.py  notify(): recipients, rendering, inbox rows and history rows, in the caller's transaction
    delivery.py    sends queued e-mails after the commit (mailer.py talks SMTP)
    scheduler.py   reminders (upcoming classes, assessment deadlines) and resending interrupted e-mails
    inbox.py       the user's own notifications: list, read / unread, dismiss
    admin.py       configuration for administrators: texts, channels, recipient groups, reminder days, preview, test
    history.py     the history: recipient, type, sent date, delivery status; summary, export, resend

Kept free of imports, so that importing one module does not load the rest.
"""
