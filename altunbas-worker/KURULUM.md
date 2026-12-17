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
