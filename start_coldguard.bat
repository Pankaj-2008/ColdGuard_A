@echo off
title ColdGuard AI Launcher
echo ============================================
echo    Starting ColdGuard AI Project...
echo ============================================

start "ColdGuard Python ML API" cmd /k "python ai_server.py"
start "ColdGuard Email Server" cmd /k "cd backend && node server.js"

timeout /t 3 /nobreak >nul
start index.html

echo.
echo All services started! Keep the terminal windows open.