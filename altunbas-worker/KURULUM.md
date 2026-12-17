# ALTUNBAŞ Pazaryeri Okuma Servisi — Kurulum

Bu servis Cloudflare Workers üzerinde çalışır. Bilgisayar kapalıyken de
pazaryeri verilerini okur, durumu saklar ve Claude'a bağlanır.

**Sadece okuma yapar.** Fiyat, stok, sipariş, iade, fatura üzerinde hiçbir
değişiklik yapmaz. Cube/Volant entegrasyonuna dokunmaz.

---

## Mehmet'in yapacakları — adım adım

### 1. Cloudflare hesabı aç (ücretsiz)
- https://dash.cloudflare.com/sign-up
- E-posta + şifre. Kredi kartı istemiyor.

### 2. KV deposu oluştur (durum ve geçmiş burada tutulacak)
- Sol menü: **Storage & Databases → KV**
- **Create a namespace** → ad: `altunbas-durum` → Add
- Oluşan **Namespace ID**'yi kopyala (uzun bir harf-rakam dizisi)
- Bana gönder, `wrangler.toml` dosyasına ben yazayım

### 3. Worker'ı oluştur
- Sol menü: **Compute (Workers) → Create**
- **Import a repository** → GitHub hesabını bağla
- Depo: `mehmetyildirmm/mydigital-site`
- **Root directory**: `altunbas-worker`
- Deploy

### 4. Gizli bilgileri gir (EN ÖNEMLİ ADIM)
Worker sayfasında: **Settings → Variables and Secrets → Add**
Her birini **Secret** (Encrypt) olarak ekle, Plain text olarak DEĞİL:

| Ad | Değer |
|---|---|
| `TY_SELLER_ID` | 1009066 |
| `TY_API_KEY` | Trendyol panelindeki API Key |
| `TY_API_SECRET` | Trendyol panelindeki API Secret |
| `MCP_TOKEN` | Uzun rastgele bir parola (sen uydur, 40+ karakter) |

Hepsiburada bilgileri gelince ayrıca eklenecek:
`HB_MERCHANT_ID`, `HB_USER`, `HB_PASS`

> Bu değerler GitHub deposuna veya koda **asla** yazılmaz. Sadece burada durur.

### 5. Claude'a bağla
- Worker adresini kopyala: `https://altunbas-pazaryeri.<hesabin>.workers.dev`
- claude.ai → **Ayarlar → Bağlantılar → Özel bağlantı ekle**
- Adres: yukarıdaki adresin sonuna `/mcp`
- Kimlik doğrulama: **Bearer token**, değer = 4. adımdaki `MCP_TOKEN`

### 6. Test
Bana "kuruldu" de. Şunları doğrularım:
- Bağlantı çalışıyor mu
- Bilgisayarın kapalıyken otomatik görev çalışıyor mu
- Cron saatlik kontrolü yapıyor mu

---

## Güvenlik

- **Kimlik doğrulaması zorunlu.** `MCP_TOKEN` olmadan her istek 401 döner.
  İnternete açık ama yetkisiz erişime kapalı.
- **Sadece GET.** Yazma ihtimali olan yol parçaları (`update`, `create`,
  `price-and-inventory`, `cancel`, `approve` ...) kod içinde ayrıca engellenir.
- **Anahtarlar kodda yok**, Cloudflare Secrets'ta.

## Ücret

Cloudflare ücretsiz planı: günde 100.000 istek, Cron Triggers dahil, KV günde
100.000 okuma / 1.000 yazma. Bizim ihtiyacımız günde birkaç yüz istek.
**Ücretli bir şey başlatılmayacak.**

---

## Kontrol sıklıkları ve ücretsiz plan bütçesi

Cloudflare ücretsiz planda **hesap başına en fazla 5 cron tetikleyici** var.
Bu yüzden tek bir cron (her dakika) kurulur, hangi işin sırası geldiğine
`src/zamanlayici.js` karar verir.

| İş | Hedef aralık | Simülasyonda (2 saat) | Hedef |
|---|---|---|---|
| Siparişler | 2 dk | 59 | 60 |
| Müşteri soruları | 2 dk | 59 | 60 |
| İadeler | 5 dk | 24 | 24 |
| Kargo ve faturalar | 5 dk | 24 | 24 |
| Stok | 10 dk | 11 | 12 |
| Buybox | 15 dk | 8 | 8 |

Hafif işler (sipariş, soru, iade, kargo) aynı turda birlikte çalışır.
Ağır işler (stok, buybox) tek başına çalışır — alt istek ve CPU sınırı için.

### Günlük bütçe

| Kaynak | Kullanım | Ücretsiz sınır | Durum |
|---|---|---|---|
| Worker çağrısı | 1.440/gün | 100.000/gün | %1,4 |
| Trendyol API isteği | ~2.450/gün | — | — |
| Alt istek (tur başına) | en çok 4 | 50 | güvenli |
| KV yazma | ~200-400/gün | **1.000/gün** | izlenmeli |
| CPU (tur başına) | tek iş, az alan | 10 ms | güvenli |

KV yazma sınırı en dar kısıt. Bu yüzden durum **sadece değiştiğinde** yazılır,
"son kontrol" damgası 15 dakikada bir yazılır, bildirimler tekrar engelleme
penceresine takılırsa hiç yazılmaz.

### Stok ve buybox dilimleme

604 ürün tek turda okunamaz (CPU ve alt istek sınırı). Her stok turunda bir
sayfa (200 ürün), her buybox turunda 30 barkod (3 grup) okunur; sıradaki
tur kaldığı yerden devam eder.

## Bildirim önem dereceleri

| Derece | Ne zaman | Tekrar susturma | Gece (23:00-08:00) |
|---|---|---|---|
| **ACİL** | Cevaplanmamış müşteri sorusu, yeni iade | 1 saat | **Gönderilir** |
| **ÖNEMLİ** | Yeni sipariş, kargoya verilmemiş, faturasız | 3 saat | Sessiz |
| **BİLGİ** | Stok azaldı, buybox'ta 2. sıra | 12 saat | Sessiz |

Gece yalnızca ACİL bildirim anlık gider. Diğerleri sabaha bırakılır.

## Buybox fiyat hesabı

`buybox_fiyat_hesabi` aracı fiyat **önermez**, **hesaplar**:

- Komisyon düşülmüş brüt katkıyı bugünkü ve hedef fiyat için ayrı hesaplar
- Alış maliyeti verilirse net kârı ve marjı, verilmezse **net kâr hesaplamaz**
  ve bunu açıkça yazar
- Zararına satış olacaksa "bu fiyata inilmemeli" uyarısı verir
- Her sonuçta şu uyarı döner: **fiyat düşürmek buybox kazanmayı garanti etmez**;
  Trendyol sıralamayı satıcı puanı, termin süresi, iptal oranı ve kargo
  performansına da bakarak belirler

**Hiçbir fiyat değiştirilmez.** Serviste yazma yapan uç nokta yoktur.
