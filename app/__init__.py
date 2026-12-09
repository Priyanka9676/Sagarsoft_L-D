"""Sagarsoft LMS backend: one FastAPI application.

  core/          config, database, security (JWT + RBAC), CORS, constants, enums, helpers
  models/        SQLAlchemy tables, one module per area
  schemas/       Pydantic request/response models, one module per area
  routers/       HTTP routes only: read the request, call a service, return its answer
  services/      business rules; the only layer that commits, flushes or rolls back
  repositories/  database queries
"""
