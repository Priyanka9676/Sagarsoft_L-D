"""Everything about notifications (in-app and e-mail), layered like the rest of the app (docs/ARCHITECTURE.md):

    routers/       /lms/notifications: admin.py (settings, history) and inbox.py (the signed-in user's own)
    services/      business rules; services/__init__.py lists the modules
    repositories/  store.py (the notification tables) and audience.py (who notifications go to)
    models.py      the tables (registered by app.models, import them from there)
    schemas.py     request / response bodies

The rest of the app sends a notification through services/events.py. Course announcements are a feature of their own
that uses notifications (app/services/announcements.py).

Kept free of imports: app.models imports models.py, so loading more here would be circular.
"""
