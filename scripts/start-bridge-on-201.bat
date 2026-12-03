@echo off
title Charu HCM - ZKTeco Dual-Relay Bridge (192.168.1.201:8580 -> BioTime:8581 + Supabase)
echo ========================================================================
echo   Charu Ceramic Industries Ltd. - ZKTeco Server Bridge (192.168.1.201)
echo   Listen Port   : 8580 (Receives punches from .203, .205, .207)
echo   BioTime Port  : http://127.0.0.1:8581 (Local BioTime forward)
echo   Cloud Sync    : Supabase + https://charuhr.pages.dev
echo ========================================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js v18+ is not installed on this PC!
  echo Please install Node.js LTS from https://nodejs.org and run again.
  pause
  exit /b 1
)

set LOCAL_ADMS_PORT=8580
set UPSTREAM_ZK_URL=http://127.0.0.1:8581

if exist "%~dp0zkteco-charu-bridge.mjs" (
  node "%~dp0zkteco-charu-bridge.mjs"
) else if exist "%~dp0..\zkteco-charu-bridge.mjs" (
  node "%~dp0..\zkteco-charu-bridge.mjs"
) else (
  echo [ERROR] zkteco-charu-bridge.mjs not found in this folder!
  pause
  exit /b 1
)

pause
