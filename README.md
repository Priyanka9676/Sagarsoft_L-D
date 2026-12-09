# Sagarsoft L&D LMS

One repository for the whole app.

| Folder | What it is | Run guide |
| --- | --- | --- |
| [backend/](backend/) | FastAPI API (Python) | [backend/README.md](backend/README.md) |
| [frontend/](frontend/) | React + Vite web app | [frontend/README.md](frontend/README.md) |

Run every command from inside the folder it belongs to, for example `cd backend` before starting the API, and `cd frontend` before `npm install` / `npm run dev`.

CI lives in `.github/workflows/`: `backend-ci.yml` runs only when `backend/` changes, and `frontend-ci.yml` runs only when `frontend/` changes.
