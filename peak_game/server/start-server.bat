@echo off
chcp 65001 >nul
title PEAK co-op relay server
echo ============================================
echo   PEAK 협동 등반 - 온라인 co-op 서버 시작
echo   친구와 같은 "방 코드"로 입장하면 함께 등반!
echo   (창을 닫으면 서버가 종료됩니다)
echo ============================================
node "%~dp0server.js"
pause
