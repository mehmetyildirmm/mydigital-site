/**
 * Merkezi zamanlayıcı.
 *
 * Cloudflare ücretsiz planında hesap başına en fazla 5 cron tetikleyici var,
 * bu yüzden TEK bir cron (her dakika) kurulur ve hangi kontrolün sırası
 * geldiğine burası karar verir.
 *
 * Ücretsiz plan kısıtları ve bunlara nasıl uyulduğu:
 *   - İstek: 100.000/gün. Dakikada 1 cron = 1.440/gün. Rahat.
 *   - KV yazma: 1.000/gün. Bu yüzden durum SADECE DEĞİŞTİĞİNDE yazılır,
 *     "son kontrol" damgası ise 15 dakikada bir yazılır.
 *   - Alt istek: 50/çağrı. Buybox ve stok dilimlere bölünür.
 *   - CPU: 10 ms/çağrı. Bu yüzden her turda tek bir iş yapılır,
 *     JSON'dan sadece gereken alanlar okunur.
 */

export const ARALIKLAR = {
  siparisler: 1,
  sorular: 2,
  iadeler: 4,
  kargoFatura: 3,
  stok: 8,
  buybox: 12,
  /* İptaller: varsayılan sipariş sorgusunda GÖRÜNMEZLER, ayrı sorgu gerekir.
     6 dakika, mevcut işlerin hiçbirini yavaşlatmadan boş dakikalara oturur. */
  iptaller: 6,
  /* 21.12.2026 — HEPSIBURADA CANLI YOKLAMASI.
     Mehmet Bey: "Hepsiburada ofiste hala aktif gorunmuyor."
     Kok sebep: HB'nin durumu YALNIZCA Secret'larin varligina bakiyordu
     ("yapilandirildi"), hicbir zaman CANLI bir cagri yapilmiyordu. Trendyol'un
     yaninda olu duruyordu ve hbCanliIlan / hbCanliDogrulananServis alanlarini
     KV'ye YAZAN HICBIR SEY YOKTU — her zaman bos donuyorlardi.
     Artik 15 dakikada bir gercek bir GET yapilir ve olculen durum yazilir. */
  hbCanli: 15,
};

/* Alt istek maliyeti (ölçülen). Cloudflare sınırı çağrı başına 50;
   40'ta tutup 10 pay bırakıyoruz. */
export const ALT_ISTEK = {
  siparisler: 1, sorular: 1, iadeler: 1, kargoFatura: 2, stok: 7, buybox: 26,
  iptaller: 1, hbCanli: 2 };
const BUTCE = 40;

/* Yalnızca buybox turu tek başına alır: 26 alt istek ve en ağır JSON ayrıştırma
   onda. Stok (7 alt istek) artık hafif işlerle aynı turda çalışabiliyor —
   önceki sürümde gereksiz yere tek başına çalışıyor ve hafif işleri öteliyordu. */
export const TEK_BASINA = new Set(["buybox"]);
export const AGIR = new Set(["stok", "buybox"]);   /* geriye dönük uyumluluk */

/* DETERMİNİSTİK ÇİZELGE — 18.12.2026
 *
 * KV yazma (1.000/gün) ile API kontrolü (100.000/gün) AYRI kaynaklardır.
 * Önceki sürüm ikisini birbirine bağlamıştı: sıra KV'deki `sonCalisma`dan
 * okunuyordu, bu alan her turda değiştiği için durum her turda yazılıyordu.
 * Ölçüm: günde 1.224 yazma.
 *
 * Artık sıra yalnızca dakikadan hesaplanır; KV'den çizelge okunmaz. Durum
 * belgesi yalnızca GERÇEK VERİ değiştiğinde veya 20 dakikalık damga turunda
 * yazılır. Bu sayede kontrol sıklığını DÜŞÜRMEK yerine ARTIRABİLDİK.
 *
 * Eski sisteme göre en uzun bekleme (simülasyon, 24 saat):
 *   siparişler  2 dk  → 2 dk   (aynı, ama günde 528 yerine 1.184 deneme)
 *   sorular     2 dk  → 2 dk   (aynı)
 *   iadeler     5 dk  → 4 dk   (daha hızlı)
 *   kargoFatura 5 dk  → 6 dk   (1 dk geride — en az zaman kritik iş)
 *   stok       10 dk  → 8 dk   (daha hızlı)
 *   buybox     15 dk  → 12 dk  (daha hızlı)
 * Beklenen: ~244 KV yazma/gün, ~7.500 API isteği/gün.
 * GERÇEK sayım Worker içinde tutulur ve sistem_durumu ile raporlanır. */
export const FAZ = {
  siparisler: 0,
  sorular: 0,
  iadeler: 1,
  kargoFatura: 2,
  stok: 5,
  buybox: 11, iptaller: 3,
  /* Faz 7: buybox (11) ve stok (5) ile ayni dakikaya dusmez. */
  hbCanli: 7 };

/**
 * Bu dakikada hangi işler çalışmalı?
 * Yalnızca dakikaya bakar; KV durumu gerekmez.
 * sonCalisma verilirse YALNIZCA kesinti sonrası telafi için kullanılır.
 */
export function sirasiGelenler(dakika, sonCalisma = {}) {
  const aday = [];
  for (const [ad, aralik] of Object.entries(ARALIKLAR)) {
    const faz = FAZ[ad] || 0;
    const sirasi = ((dakika - faz) % aralik + aralik) % aralik === 0;
    const son = sonCalisma[ad];
    const telafi = son != null && dakika - son >= aralik * 3;  /* kesinti sonrası */
    if (sirasi || telafi) aday.push(ad);
  }
  if (!aday.length) return [];
  const tek = aday.find((a) => TEK_BASINA.has(a));
  if (tek) return [tek];
  /* Ucuz işi önce al: alt istek bütçesine en çok iş sığsın. */
  aday.sort((a, b) => (ALT_ISTEK[a] || 1) - (ALT_ISTEK[b] || 1));
  const secim = [];
  let butce = 0;
  for (const a of aday) {
    const m = ALT_ISTEK[a] || 1;
    if (butce + m <= BUTCE) { secim.push(a); butce += m; }
  }
  return secim;
}

/* Sepette365 katalog adımı: 4 dakikada bir KENDİ turu (10 ms CPU bütçesi yalnız onun).
   Çizelgede stok, buybox veya hbCanli olan dakikalar atlanır. Telafiye değil, yalnız
   dakikaya bakar: KV'deki sonCalisma eski kaldığı için telafi listesi neredeyse hep doludur. */
export function sepetDakikasi(dakika) {
  return dakika % 4 === 2 && !sirasiGelenler(dakika).some((a) => AGIR.has(a) || a === "hbCanli");
}

/** Geriye dönük uyumluluk: tek iş isteyen çağrılar için. */
export function sirasiGelen(dakika, sonCalisma = {}) {
  const l = sirasiGelenler(dakika, sonCalisma);
  return l.length ? l[0] : null;
}

/* ---------------- bildirim önem dereceleri ---------------- */

export const ONEM = { ACIL: "acil", ONEMLI: "onemli", BILGI: "bilgi" };

/** Gece 23:00–08:00 (Istanbul) sadece ACİL anlık gider. */
export function geceMi(tarih = new Date()) {
  const ist = new Date(tarih.getTime() + 3 * 60 * 60 * 1000);
  const s = ist.getUTCHours();
  return s >= 23 || s < 8;
}

/**
 * Bildirim gönderilsin mi?
 *  - Gece: sadece ACİL
 *  - Aynı imzalı bildirim: ACİL 1 saat, ÖNEMLİ 3 saat, BİLGİ 12 saat susar
 */
export function bildirimGonderilsinMi(onem, imza, gecmis = [], simdi = Date.now()) {
  if (geceMi(new Date(simdi)) && onem !== ONEM.ACIL) {
    return { gonder: false, sebep: "gece-sessiz" };
  }
  const sus = { [ONEM.ACIL]: 1, [ONEM.ONEMLI]: 3, [ONEM.BILGI]: 12 }[onem] || 3;
  /* KV'den dizi olmayan (null, bozuk veya eski biçimli) bir değer gelirse
     .find çöker ve bildirim yapan HER iş durur. 18.12.2026'da yaşanan
     31 dakikalık kesintiyle aynı sınıf hata; burada sessizce tolere edilir. */
  const liste = Array.isArray(gecmis) ? gecmis : [];
  const ayni = liste.find((b) => b && b.imza === imza);
  if (ayni && simdi - new Date(ayni.zaman).getTime() < sus * 3600_000) {
    return { gonder: false, sebep: "tekrar-engellendi" };
  }
  return { gonder: true, sebep: null };
}

/* ---------------- buybox fiyat değerlendirmesi ---------------- */

/**
 * Buybox için fiyat düşürmenin kâra etkisi.
 *
 * ÖNEMLİ: Bu bir ÖNERİ DEĞİLDİR, bir HESAPTIR. Fiyat düşürmek buybox
 * kazanmayı GARANTİ ETMEZ — Trendyol sıralamayı fiyat dışında satıcı puanı,
 * termin süresi, iptal oranı ve kargo performansına da bakarak belirler.
 * Rakip de aynı anda fiyat düşürebilir.
 *
 * Maliyet, kargo ve komisyon yoksa yalnız fark döner. Tam net kâr ve fiyat
 * önerisi üretilmez; maliyetler verilirse yalnız katkı senaryosu hesaplanır.
 */
export function buyboxDegerlendir({ bizimFiyat, buyboxFiyat, komisyonOrani, alisMaliyeti = null, kargoMaliyeti = null }) {
  if (!Number.isFinite(bizimFiyat) || !Number.isFinite(buyboxFiyat) ||
      bizimFiyat <= 0 || buyboxFiyat <= 1) return { hesaplanamadi: "fiyat eksik/geçersiz" };
  const eksik = [];
  if (!Number.isFinite(alisMaliyeti) || alisMaliyeti <= 0) eksik.push("alisMaliyeti");
  if (!Number.isFinite(kargoMaliyeti) || kargoMaliyeti < 0) eksik.push("kargoMaliyeti");
  if (!Number.isFinite(komisyonOrani) || komisyonOrani < 0 || komisyonOrani > 100) eksik.push("komisyonOrani");
  if (eksik.length) return { bizimFiyat, buyboxFiyat,
    farkTL: Math.round((bizimFiyat-buyboxFiyat)*100)/100,
    eksikVeri: eksik, netKar:null,
    hesaplanamadi:"Maliyet/veri eksik; fiyat önerisi ve kâr hesabı yok." };
  const hedef = buyboxFiyat - 1; // varsayımsal senaryo; öneri değil
  const k = (komisyonOrani || 0) / 100;

  const brutSimdi = bizimFiyat * (1 - k) - kargoMaliyeti;
  const brutHedef = hedef * (1 - k) - kargoMaliyeti;
  const sonuc = {
    bizimFiyat, buyboxFiyat, senaryoFiyati: hedef,
    indirimTL: Math.round((bizimFiyat - hedef) * 100) / 100,
    indirimYuzde: Math.round(((bizimFiyat - hedef) / bizimFiyat) * 10000) / 100,
    brutKatkiSimdi: Math.round(brutSimdi * 100) / 100,
    brutKatkiHedef: Math.round(brutHedef * 100) / 100,
    brutKayipAdetBasi: Math.round((brutSimdi - brutHedef) * 100) / 100,
    uyari: "Fiyat düşürmek buybox kazanmayı garanti etmez: satıcı puanı, termin, iptal oranı ve kargo performansı da etkiler.",
  };

  const netSimdi = brutSimdi - alisMaliyeti;
  const netHedef = brutHedef - alisMaliyeti;
  sonuc.tahminiKatkiSimdi = Math.round(netSimdi * 100) / 100;
  sonuc.tahminiKatkiHedef = Math.round(netHedef * 100) / 100;
  sonuc.tahminiKatkiMarjiYuzde = Math.round((netHedef / hedef) * 10000) / 100;
  sonuc.senaryodaNegatifKatki = netHedef < 0;
  sonuc.netKar = null;
  sonuc.netKarNotu = "Sadece verilen alış, komisyon ve kargo giderleriyle katkı senaryosu; reklam/vergi/diğer giderler dahil değildir. Fiyat önerisi değildir.";
  return sonuc;
}
