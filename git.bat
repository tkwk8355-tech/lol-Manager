@echo off
cd /d "%~dp0"
rem ==========================================================
rem  tmp_commit.bat - 바뀐 파일을 전부 커밋하고, 원하면 GitHub에도 올린다
rem  - 커밋 메시지는 같은 폴더의 tmp_commit_msg.txt 내용을 쓴다
rem  - 비밀 파일(.env, *.pem, 토큰, 쿠키)과 큰 압축 파일은 .gitignore 로 빠진다
rem  * tmp_ 로 시작해서 .gitignore 에 걸려 커밋되지 않는 파일
rem ==========================================================

echo ===== 커밋될 변경 사항 =====
git.exe add -A
git.exe status --short
echo.
git.exe diff --cached --quiet
if not errorlevel 1 (
  echo 커밋할 변경 사항이 없어요.
  goto :askpush
)
echo 위 목록에 비밀번호/토큰 파일이 없는지 확인하세요.
choice /M "이대로 커밋할까요"
if errorlevel 2 (
  git.exe reset -q
  echo 취소했어요.
  pause
  exit /b
)
git.exe commit -F tmp_commit_msg.txt
echo.
git.exe log --oneline -1
echo 커밋 완료!

:askpush
echo.
choice /M "GitHub에도 올릴까요 (push)"
if errorlevel 2 (
  echo 내 PC에만 커밋해 뒀어요. 나중에 tmp_push.bat 으로 올릴 수 있어요.
  pause
  exit /b
)
call "%~dp0tmp_push.bat"
