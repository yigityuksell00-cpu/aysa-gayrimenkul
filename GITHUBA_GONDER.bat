@echo off
chcp 65001 >nul
title AYSA Gayrimenkul - GitHub ve Render Otomatik Canlıya Alma
echo ====================================================================
echo   🏢 AYSA GAYRİMENKUL - GITHUB VE RENDER CANLI YAYINA ALMA ARACI
echo ====================================================================
echo.
set PATH=C:\Users\yigit\AppData\Local\Programs\MinGit\cmd;%PATH%
cd /d "c:\Users\yigit\Downloads\Local AYSA Project"

echo [1/3] Güncel Değişiklikler Kontrol Ediliyor...
git status -s

echo.
echo [2/3] GitHub'a Gönderiliyor (origin main)...
echo.
echo  * NOT: Ekranda veya tarayıcınızda GitHub giriş penceresi açılırsa
echo    "Sign in with your browser" veya "Authorize" butonuna tıklayınız.
echo.
git push -u origin main

if %ERRORLEVEL% EQU 0 (
    echo.
    echo ====================================================================
    echo   🎉 TEBRİKLER! TÜM GÜNCELLEMELER BAŞARIYLA GİTHUB'A YÜKLENDİ!
    echo.
    echo   Render.com şu anda yeni sürümü otomatik olarak çekip derliyor.
    echo   1-2 dakika içinde canlı adresiniz güncellenmiş olacaktır:
    echo   🌐 Canlı Link: https://aysa-gayrimenkul.onrender.com
    echo ====================================================================
) else (
    echo.
    echo [!] Gönderme sırasında bir sorun oluştu veya oturum tamamlanmadı.
)
echo.
pause
