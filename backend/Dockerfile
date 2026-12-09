FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app

# Uploaded files (SCORM packages, course covers, module media) go under /data, which is a mounted
# persistent volume in production - see the KANVAS_*_DIR settings in .env.example.
ENV KANVAS_SCORM_DIR=/data/scorm/packages \
    KANVAS_COURSE_COVERS_DIR=/data/course-covers \
    KANVAS_MODULE_MEDIA_DIR=/data/module-media \
    KANVAS_LMS_HR_POLICY_DIR=/data/hr-policy

EXPOSE 8000

# One worker on purpose: startup creates/upgrades tables and seeds, and the lifespan runs the
# housekeeping loop - more workers (or replicas) would each run both.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
