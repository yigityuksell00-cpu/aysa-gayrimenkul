@echo off
title AYSA Global Gayrimenkul - Balıkesir Altıeylül Portföy Sistemi
color 0B
chcp 65001 >nul

echo ================================================================
echo           AYSA GLOBAL GAYRIMENKUL MOBIL OFIS SISTEMI
echo              Balıkesir Altıeylül Portföy Havuzu
echo ================================================================
echo.
echo  [1/2] Baglantilar hazirlaniyor...
echo.

start "" "http://localhost:3000"

echo  [2/2] Sunucu baslatildi!
echo.
echo  PC'den Giris:       http://localhost:3000
echo  Telefondan Giris:   http://192.168.1.103:3000
echo.
echo  Patron Murat Özcan ve danismanlar ayni Wi-Fi agindayken
echo  telefonlarindan yukaridaki adresi veya ekrandaki QR kodu
echo  okutarak aninda girebilir.
echo.
echo ================================================================
echo.

node server.js

pause
