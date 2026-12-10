"""Creates (or resets) a user of the application, by default an admin. Run by hand, after `python -m app.setup_db`:

    python -m app.seed.create_user --employee-code ADMIN001 --name "Asha Admin"

The one-time temporary password is printed once to the console; it is not stored anywhere else.
Nothing here runs automatically and no DDL is executed.
"""
import argparse
import sys

from sqlalchemy import select

from ..core.database import SessionLocal
from ..core.enums import RoleCode
from ..models import LmsUser, Role
from ..core.security import generate_temp_password, hash_password


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--employee-code", required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("--role", default="admin", choices=[r.value for r in RoleCode])
    args = ap.parse_args()
    with SessionLocal() as db:
        role = db.scalars(select(Role).where(Role.code == args.role)).first()
        if role is None:
            print("Roles are not there - run python -m app.setup_db first", file=sys.stderr)
            return 1
        user = db.scalars(select(LmsUser).where(LmsUser.employee_code == args.employee_code)).first()
        temp = generate_temp_password()
        if user is None:
            user = LmsUser(employee_code=args.employee_code, name=args.name, password_hash=hash_password(temp), role_id=role.id)
            db.add(user)
            action = "created"
        else:
            user.password_hash, user.role_id, user.is_active, user.failed_attempts, user.locked_until = hash_password(temp), role.id, True, 0, None
            user.token_epoch += 1
            action = "reset"
        db.commit()
        print(f"User {args.employee_code} {action} (role {role.code}). Temporary password (shown once): {temp}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
