# Sepette365 katalog işleyici

24.12.2026: mevcut dakikalık zamanlayıcıya bağlandı (4 dakikada bir kendi turu; stok/buybox/hbCanli dakikaları atlanır). Testler sentetik; gerçek XML sonucu `sistem_durumu.sepette365` alanından izlenir. Aşağıdaki "bu PR'da YOK" notları önceki taslağa aittir.
Geri alma: birleştirme commit'ini `git revert -m 1` ile geri al; Secret ve KV verisi silinmez.

## Varsayımlar (gerçek dosyayla doğrulanacak)
- Kök `<products>`, her ürün öz niteliksiz `<product>`, alanlar alt etiket.
- `active` 0/1, `quantity` tam sayı, `price` ondalık (binlik ayırıcı yok), `currency` TRY.
- `description`/`detail` içinde düz `</product>` geçmez (geçerse tur reddedilir, eski katalog kalır).

## Kurallar
- Anahtar `id`; çakışan `id` tüm turu reddeder. Çakışan barkod işaretlenir, barkodla eşleme yapılmaz.
- Stok durumu (`active` + `quantity`) ve fiyat ayrı. `listPrice` / `in_discount` alınmaz; indirim iddiası üretilmez.
- Açıklama ve özellikler saklanmaz; metinlerden HTML atılır; DTD reddedilir, dış varlık çözülmez.
- Boş, HTML, yarım, aşırı büyük veya ürün sayısı %30'dan fazla düşen kaynak eski kataloğu ezmez.

## Çeyiz sayımı ve stok etiketi
- Grup yalnız `category` alanından, model sayısı `productCode` alanından; ürün adından tahmin yok. Aksesuar/yedek/deterjan dışarıda.
- "Çeyiz Setleri" ayrı `ceyizSetleri` grubudur ve tekil beyaz eşya adetlerine katılmaz.
- `kaynakStoklu` = aktif + adet>0; satışa hazır demek değildir (`kaynakStokluFiyatsiz` ayrıca sayılır).
- Kural ÖNERİdir (`oneri-onay-bekliyor`): gerçek XML kategorileri görülünce `kapsamDisiKategoriler` ile doğrulanacak.
- Stok yalnız XML kaynak stoğudur: `fizikselMagazaStogu: false`; ekrana bağlanırsa `stokEtiketi` gösterilmelidir.

CPU rakamları yalnız sentetik Node ölçümüdür; Cloudflare'de 10 ms aşılabilir.

## Geri alma
Bu PR birleştirilmedi; canlıda geri alınacak bir şey yoktur. Dalda son değişiklik: `git revert <commit>`.
Birleştirildikten sonra: birleştirme commit'i `git revert -m 1 <commit>` ile geri alınır (squash ise `-m` olmadan).
Zamanlayıcıya bağlanmadıkça KV'ye yazılmaz; Secret kaldırılırsa işleyici `kapali` döner. KV verisi silinmez.

## Bütçe (Node'da sentetik ~6,5 MB, 737 ürün; Cloudflare'de ÖLÇÜLMEDİ)
| Adım | CPU |
|---|---|
| Tek seferde ayrıştırma (kullanılmıyor) | ~39–44 ms |
| İndirme + zarf denetimi | ~6–8 ms |
| Dilim (256 KB, 26 adet) | ort. ~2 ms, azami ~6 ms |
| Birleştirme + çeyiz sayımı | ~6 ms (sentetik; önceki ölçüm ~2 ms) |

Ücretsiz plan sınırı çağrı başına 10 ms. Pay dar: canlıya almadan önce Cloudflare'de ölçülmeli
(gerçek satırlar sentetikten büyükse durum belgesi ve CPU artar).
KV: tur başına ~30 yazma, 6 saatte bir tur ≈ 120/gün (sınır 1.000; mevcut kullanım buna eklenir).
Yedek yol: ölçüm 10 ms'yi aşarsa dilimi küçült; yetmezse ücretli Workers planı (ayrı onay, fiyat teyidi gerekir).

## Yetkili erişim
`GET /uygulama/katalog`: mevcut Cloudflare Access + rol kapısı; yalnız sayımlar, tazelik ve hata kodu.
Ürün satırları KV'de (`sepette365:katalog`). Tek okuma yolu yetkili MCP aracı `sepette365_urunler`
(mevcut `/mcp` jeton kapısı; açık rota yok, KV'ye yazmaz, sayfa en fazla 50, XML adresi ve maliyet dönmez).

## Etkinleştirme (bu PR'da YOK)
1. Secret `SEPETTE365_XML_URL` (yalnız bu Worker; adres repoya, sohbete, loga yazılmaz).
2. `scheduled` içinde, başka iş olmayan dakikalarda `sepette365Adimi(env)` çağrısı (ayrı küçük PR).
3. Cloudflare'de CPU ölçümü, ilk turun sayımlarının paneldeki XML sayımlarıyla karşılaştırılması.

## Cube Ajans bağımlılık envanteri (bu depo)
- `src/index.js` `tabloAnaliz` uyarı metni: "Cube Ajas bağlantısı yok" (yalnız metin).
- `src/hepsiburada.js` başlık yorumu; `KURULUM.md` "dokunmaz" notu.
- Bu depoda Cube API çağrısı veya Cube ekranı bulunmadı. Metinler bu PR'da değiştirilmedi.
- Depo dışı zamanlanmış görevler ayrıca izlenir. Tarihsel kayıtlar silinmez.
