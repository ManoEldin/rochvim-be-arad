@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [שגיאה] לא נמצא Node.js במחשב. התקינו Node 22 ומעלה מאתר nodejs.org ונסו שוב.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo מתקין תלויות בפעם הראשונה...
  call npm install
  if errorlevel 1 (
    echo [שגיאה] ההתקנה נכשלה.
    pause
    exit /b 1
  )
)

if not exist "client\dist\index.html" (
  echo בונה את קבצי המשחק בפעם הראשונה...
  call npm run build
  if errorlevel 1 (
    echo [שגיאה] הבנייה נכשלה.
    pause
    exit /b 1
  )
)

echo מפעיל את רוכבים בערד על http://localhost:8080 ...
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:8080"
call npm start
pause
