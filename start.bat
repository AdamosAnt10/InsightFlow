@echo off
rem Starts InsightFlow. Keep this window open while you use the app; Ctrl+C stops it.
cd /d "%~dp0backend"
if not exist .venv\Scripts\python.exe (
  echo Missing backend\.venv. See README.md, "First installation".
  pause
  exit /b 1
)
if not exist .env (
  echo Missing backend\.env. See README.md, "First installation".
  pause
  exit /b 1
)
if not exist ..\frontend\dist\index.html (
  echo Missing frontend\dist. See README.md, "First installation".
  pause
  exit /b 1
)
echo InsightFlow: http://localhost:8000
.venv\Scripts\python.exe -m uvicorn app.main:create_app --factory --port 8000
pause
