# Çift Yönlü Görsel ve Stereo Ses Paneli

Bu proje, hiçbir sunucu kurulumu veya ücretli abonelik gerektirmeden doğrudan tarayıcıda çalışan, gizlilik odaklı, açık kaynaklı bir **çift yönlü görsel ve stereo ses senkronizasyon** web uygulamasıdır.

> **Sorumluluk Reddi / Tıbbi Cihaz Değildir:** Bu yazılım kişisel ve açık kaynaklı bir görsel-işitsel senkronizasyon projesidir. Tıbbi cihaz değildir; tıbbi tanı, tedavi veya tek başına denetimsiz kullanım amacı taşımaz. Yazılım MIT Lisansı kapsamında herhangi bir garanti verilmeksizin **"olduğu gibi"** sunulur.

## Öne Çıkan Özellikler

- **Yönetici ve Katılımcı Ekranı Ayrımı:** Ana sayfa doğrudan yönetici kontrol panelini açar. Paylaşılan `#oturum=...` bağlantısı ise dikkat dağıtmayan tam ekran katılımcı arayüzünü açar.
- **Şifreli Tarayıcılar Arası Eşzamanlılık (WebRTC P2P):** Hız, şekil, renk, ses türü ve başlat/durdur komutları yönetici tarayıcısından doğrudan katılımcı tarayıcısına şifreli olarak aktarılır.
- **Tek Katılımcı Otomatik Kilidi:** Aynı davet bağlantısına 1 katılımcı bağlandığında oturum otomatik kilitlenir. İkinci bir cihaz veya sekme aynı linki açarsa **"Oturum Dolu"** uyarısı alır ve aktif oturumu bozmaz.
- **Geçici oturum ayarları:** Yönetici sekmesinde ayarlar geçici olarak saklanır. Sayfa yenilendiğinde ayarlar korunur ve yeni bir davet bağlantısı oluşturulur. Akış kendiliğinden başlamaz.
- **Ayar doğrulama ve durdurma:** Yönetici, ayarların katılımcıda uygulanıp uygulanmadığını görebilir. Katılımcı **Durdur** ile akışı hemen durdurabilir. Bağlantı kesildikten sonra yeniden başlatma yöneticiye aittir.
- **Kontrolsüz Tek Başına Kullanımı Önleyen Korumalar:**
  - *Katılımcı Bağlantısı Zorunluluğu:* Oturuma bir katılımcı bağlanmadan **Başlat** butonu kilitlidir.
  - *10 Saniye Yerel Test Sınırı:* Aynı tarayıcıda açılan tek bilgisayarlık test sekmeleri her başlatmada 10 saniye sonunda otomatik durur.
  - *Rastgele Yönetici Aktivite Onayı ("Buradayım"):* Uzaktan yapılan uzun turlarda yönetici ekranında 40–50 saniyede bir rastgele **"Buradayım · Devam Et"** onayı istenir; 15 saniye içinde onaylanmazsa akış yumuşakça durur.
- **Tarayıcı İçi Stereo Ses Sentezleyici (Web Audio API):**
  - *Sürekli Stereo Geçiş* (sol ↔ sağ kesintisiz harmonik akış)
  - *Kenar Vuruşu (Harmonik)*
  - *Yumuşak Tık* (Pes / Orta / Tiz)
  - *Ahşap Tik-Tak* (Pes / Orta / Tiz)
  - *Sessiz (Sadece Görsel)*
  - Harmonik modlar için 8 farklı frekans seçeneği (**174 Hz – 852 Hz**)
- **Zoom/Meet Yankı Koruması:** Yönetici bilgisayarındaki yerel ses ön izlemesi varsayılan olarak kapalıdır.

## GitHub Pages ile Ücretsiz Yayınlama

1. GitHub'da herkese açık (`Public`) yeni bir depo (repository) oluşturun.
2. Bu klasördeki tüm dosyaları (`index.html`, `styles.css`, `audio.js`, `session.js`, `sync.js`, `app.js`, `README.md`, `LICENSE` ve `vendor/peerjs.min.js`) deponuza sürükleyip bırakın ve **Commit changes** butonuna tıklayın.
3. Deponun **Settings → Pages** menüsünden **Branch** olarak `main` (ve `/ (root)`) seçip **Save** butonuna basın.
4. 1–2 dakika içinde `https://kullaniciadiniz.github.io/depo-adiniz/` adresiniz kalıcı ve ücretsiz olarak yayına girecektir.

## Yerel Bilgisayarda Test Etme

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

Ardından tarayıcınızda `http://localhost:8080` adresini açın.

## Lisans

Bu proje [MIT Lisansı](./LICENSE) altında lisanslanmıştır.

## Geliştirme
- `npm install && npm test`: Playwright ile duman testi (yönetici ekranı açılıyor mu, davet linki, aynı tarayıcıda katılımcı bağlantısı).
- Her `push` sonrası GitHub Actions aynı testi çalıştırır (`.github/workflows/smoke.yml`).
- Önbellek sorunlarına karşı betiklerde `?v=` sürüm numarası kullanılır; dosyaları değiştirince `index.html` içindeki `V` değerini artırın.
- Uzak bağlantı ücretsiz PeerJS sinyal sunucusuna ve herkese açık TURN'e bağlıdır; bazı kurumsal ağlarda bağlantı kurulamayabilir.


## Proje dokümantasyonu

- [Technical documentation](docs/README.md)
- [Agent instructions](AGENTS.md)
