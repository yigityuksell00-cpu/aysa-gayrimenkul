# 🏢 AYSA Global Gayrimenkul - Mobil Ofis İçi Portföy & Talep Havuzu

Bu uygulama, **AYSA Global Gayrimenkul** ofisindeki 5 kişilik ekip (**Murat Abi ve 4 Danışman**) için özel olarak geliştirilmiş; **iOS**, **Android**, **iPad / Tablet** ve **Masaüstü** cihazlarda senkronize çalışan yerel portföy havuzudur.

---

## 🚀 Hızlı Başlatma (Tek Tıkla)

1. Klasördeki **`BASLAT.bat`** dosyasına çift tıklayın.
2. Tarayıcınızda otomatik olarak `http://localhost:3000` açılacaktır.
3. Sunucu konsolunda ve ekranın sağ üstündeki **"Mobil Bağlantı"** butonunda bir **QR Kod** ve **Wi-Fi IP Adresi** görünecektir.
4. Murat Abi veya danışmanlar, telefonlarının kamerasını ekrandaki QR koda tutarak uygulamayı anında telefonlarında açabilir!

---

## 📱 Cep Telefonuna Uygulama Olarak Yükleme (PWA)

Uygulama **App Store** veya **Google Play Store** onayı ve $99 yıllık ücret gerektirmeden, **Progressive Web App (PWA)** mimarisiyle telefonun ana ekranına gerçek bir uygulama ikonu ile eklenir:

- **iPhone / iPad (Safari):**
  1. Safari ile yerel adrese girin.
  2. Alttaki **Paylaş (Share)** simgesine dokunun.
  3. **"Ana Ekrana Ekle" (Add to Home Screen)** seçeneğini seçin.
  4. Artık telefonunuzda **AYSA Portföy** uygulaması bağımsız tam ekran olarak çalışır!

- **Android (Chrome):**
  1. Chrome ile adrese girin.
  2. Sağ üstteki **3 nokta** menüsüne dokunun.
  3. **"Uygulamayı Yükle"** veya **"Ana Ekrana Ekle"** seçeneğini seçin.

---

## 📋 Toplantı Notlarının Sisteme Entegrasyonu

Görüşme notlarınızdaki tüm maddeler eksiksiz olarak sisteme işlenmiştir:

1. **👑 Murat Abi PDF Yazdırma Motoru:**
   - **Tekil İlan:** İlan detayında tek tuşla AYSA logolu, fotoğraflı, özellikleri listeli, danışman kartvizitli kurumsal **A4 PDF Sunum Broşürü** üretir.
   - **Toplu Havuz Raporu:** "Murat Abi Paneli" üzerinden tüm ofis portföyünü toplantı masasına konacak özet tablo halinde PDF olarak döker.
2. **👑 Murat Abi Admin / Support Yetkisi:**
   - Sağ üstteki kullanıcı değiştirme butonuyla Murat Abi veya danışmanlar arasında geçiş yapılabilir.
   - Tüm ofis istatistikleri, danışman başına ilan/talep adetleri ve portföy hacmi görüntülenir.
3. **🔥 Yeni Eklenen Listesi:**
   - Ana ekranın en üstünde, son 48 saatte girilen portföyler Instagram Stories tarzında hızlı kartlarla listelenir.
4. **🎨 Logo Renginde Tasarım:**
   - AYSA Gayrimenkul kurumsal kimliğine uygun füme/antrasit zemin, okyanus mavisi vurgular ve modern tipografi kullanılmıştır.
5. **🏢 Ortak Havuz (Tüm Danışmanlar):**
   - Her danışman kendi adına portföy ekleyebilir, fiyat, metrekare, ada/parsel ve fotoğrafları güncelleyebilir.
   - İlanda portföy sorumlusu danışmanın ismi, telefonu ve tek tıkla **WhatsApp / Arama** butonları yer alır.
6. **📐 TKGM Parsel Sorgu Entegrasyonu:**
   - Ada ve Parsel numaraları girildiğinde, resmi **Tapu ve Kadastro (TKGM) Parsel Sorgu** sistemine doğrudan bağlantı sunar.
7. **🔒 Ofis İçi Gizli Notlar:**
   - Mülk sahibinin taban fiyatı, komisyon detayları, anahtarın ofisteki yeri gibi kritik notlar sadece ekip içinde görünür, PDF çıktılarında gizlenir.
8. **🎯 Müşteri Talepleri & Akıllı Eşleşme:**
   - Alıcı veya kiracı arayan müşterilerin kriterleri sisteme girilir.
   - Sistem, portföy havuzundaki uygun ilanlarla talepleri otomatik eşleştirip *"2 Uygun Portföy Bulundu"* rozeti verir.

---

## 🎨 Müşteriye Sunulacak Mockup Görselleri

Müşteriniz Murat Abi'ye WhatsApp'tan gönderebilmeniz veya sunumda gösterebilmeniz için yüksek kaliteli 5 adet görsel hazırlanmış ve klasörünüze kaydedilmiştir:

- `musteriye_sunum_gorselleri/1_mobil_ilan_havuzu.jpg`
- `musteriye_sunum_gorselleri/2_ilan_detayi_ve_pdf_yazdir.jpg`
- `musteriye_sunum_gorselleri/3_musteri_talepleri_ve_eslesme.jpg`
- `musteriye_sunum_gorselleri/4_hizli_ilan_ekleme_ve_parsel.jpg`
- `musteriye_sunum_gorselleri/5_ipad_tablet_yonetici_paneli.jpg`

---

## 🌐 Ofis Dışı (Mobil İnternet) Kullanım Seçenekleri

Uygulama şu anda ofis Wi-Fi ağında sıfır gecikmeyle yerel çalışmaktadır. Danışmanların sahada arsa veya daire gezerken mobil internetten (4.5G) bağlanabilmesi için:
- **Ücretsiz Cloud Tüneli (Cloudflare Tunnel veya ngrok):** Tek komutla güvenli bir HTTPS adresi (`https://aysa-ofis.trycloudflare.com`) oluşturulabilir.
- **Vercel / Render / Railway Dağıtımı:** Proje sıfır maliyetle bulut ortamına taşınabilir.
