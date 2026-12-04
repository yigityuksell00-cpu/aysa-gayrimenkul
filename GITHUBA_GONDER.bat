@echo off
title AYSA Gayrimenkul - GitHub ve Render Guncelleme
color 0b
cls
echo ====================================================================
echo   AYSA GAYRIMENKUL - GITHUB VE RENDER CANLI YAYINA ALMA ARACI
echo ====================================================================
echo.
echo [1/2] Baglanti ayarlaniyor...
set "PATH=C:\Users\yigit\AppData\Local\Programs\MinGit\cmd;%PATH%"
cd /d "c:\Users\yigit\Downloads\Local AYSA Project"

echo.
echo [2/2] GitHub'a gonderiliyor...
echo.
echo (Tarayicida GitHub onay penceresi acilirsa 'Authorize' tusuna basin)
echo.
git push origin main

if %ERRORLEVEL% EQU 0 (
    echo.
    echo ====================================================================
    echo   BASARILI! Guncellemeler GitHub'a gonderildi.
    echo.
    echo   Render 1-2 dakika icinde yeni surumu canliya alacaktir:
    echo   https://aysa-gayrimenkul.onrender.com
    echo ====================================================================
) else (
    echo.
    echo ====================================================================
    echo   Hata olustu veya giris iptal edildi.
    echo ====================================================================
)
echo.
pause