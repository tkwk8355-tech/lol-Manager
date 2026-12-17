@echo off
setlocal
cd /d "%~dp0"

where git.exe >nul 2>&1
if errorlevel 1 (
  echo [ERROR] git.exe not found. Install Git for Windows first.
  pause
  exit /b 1
)

if not exist ".git" (
  echo [ERROR] This folder is not a git repository.
  pause
  exit /b 1
)

echo ===== Staging =====
rem Excluded: screenshots/test artifacts and servers.json (contains passwords)
git.exe add -A -- . ":(exclude)Claude outputs" ":(exclude)servers.json"
git.exe status --short
echo.

git.exe diff --cached --quiet
if not errorlevel 1 (
  echo No changes to commit.
  goto askpush
)

if exist tmp_commit_msg.txt goto commitfile

set "MSG="
set /p "MSG=Commit message: "
if not defined MSG set "MSG=Update"
git.exe commit -q -m "%MSG%"
goto aftercommit

:commitfile
git.exe commit -q -F tmp_commit_msg.txt

:aftercommit
if errorlevel 1 (
  echo [ERROR] Commit failed.
  pause
  exit /b 1
)
echo.
git.exe log --oneline -1
echo Committed.

:askpush
echo.
git.exe remote | findstr . >nul
if errorlevel 1 (
  echo No remote configured. Commit is local only.
  pause
  exit /b 0
)
choice /M "Push to GitHub"
if errorlevel 2 (
  echo Not pushed.
  pause
  exit /b 0
)
git.exe push -u origin HEAD
pause
