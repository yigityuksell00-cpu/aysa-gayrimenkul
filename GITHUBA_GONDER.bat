@echo off
chcp 65001 >nul
title AYSA Gayrimenkul - GitHub ve Render Otomatik Yükleme
cls
echo ====================================================================
echo   🏢 AYSA GAYRİMENKUL - GİTHUB VE RENDER CANLI YAYINA ALMA ARACI
echo ====================================================================
echo.
echo   [!] Tüm sahte/test verileri sıfırlandı.
echo   [!] Fotoğraf yükleme ve müşteri paylaşım motoru hazırlandı.
echo.
echo   Şimdi güncellemeler GitHub'a gönderiliyor...
echo   Tarayıcınızda veya ekranda GitHub penceresi açılırsa 'Authorize' deyin.
echo ====================================================================
echo.
set PATH=C:\Users\yigit\AppData\Local\Programs\MinGit\cmd;%PATH%
cd /d "c:\Users\yigit\Downloads\Local AYSA Project"

git push -u origin main

if %ERRORLEVEL% EQU 0 (
    echo.
    echo ====================================================================
    echo   🎉 TEBRİKLER! GÜNCELLEMELER GİTHUB'A AKTARILDI!
    echo.
    echo   Render.com şu anda yeni sürümü otomatik derliyor.
    echo   1-2 dakika içinde canlı adresiniz güncellenmiş olacaktır:
    echo.
    echo   🌐 Canlı Link: https://aysa-gayrimenkul.onrender.com
    echo ====================================================================
) else (
    echo.
    echo ====================================================================
    echo   [!] Gönderme tamamlanamadı. 
    echo   Eğer tarayıcı açılmadıysa lütfen GitHub hesabınıza giriş yapınız.
    echo ====================================================================
)
echo.
pause
