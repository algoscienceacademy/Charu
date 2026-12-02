@echo off
title Charu HCM - ZKTeco Factory Bridge (Supabase + 192.168.1.201)
echo ============================================================
echo   Charu Ceramic Industries Ltd. - ZKTeco LAN Bridge Starter
echo ============================================================
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is not installed on this PC!
  echo Please download and install Node.js LTS from https://nodejs.org
  pause
  exit /b 1
)
echo Starting ZKTeco Bridge on Port 8580...
node "%~dp0zkteco-charu-bridge.mjs"
pause
