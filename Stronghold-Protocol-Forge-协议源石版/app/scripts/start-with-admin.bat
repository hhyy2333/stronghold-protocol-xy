@echo off
REM Stronghold Protocol - start WITH the admin API (docs/DEPLOY.md).
REM ADMIN_SECRET enables /api/admin/* ; without it every admin route answers 404.
REM Change the password: edit the NEXT line, or `set ADMIN_SECRET=<value>` before running.
setlocal
if "%ADMIN_SECRET%"=="" set ADMIN_SECRET=489b17ea8d0d1d8922f7fdb1c0ddae0ffa10198fb7b39a8a
cd /d "%~dp0.."
node server/index.js
