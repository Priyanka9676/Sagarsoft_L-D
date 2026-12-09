"""Periodic housekeeping: SCORM uploads nobody used."""
import logging

from sqlalchemy.orm import Session

from ..core.database import SessionLocal
from . import scorm

log = logging.getLogger("kanvas.maintenance")


def run_maintenance(db: Session | None = None) -> dict:
    own = db is None
    db = db or SessionLocal()
    try:
        result = {"purgedScormPackages": scorm.purge_orphans(db)}
        db.commit()
        return result
    except Exception:
        db.rollback()
        log.exception("Maintenance run failed")
        raise
    finally:
        if own:
            db.close()
