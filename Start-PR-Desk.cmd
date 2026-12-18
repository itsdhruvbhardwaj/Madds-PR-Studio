@echo off
cd /d "%~dp0"
node start-local.mjs
if errorlevel 1 pause
