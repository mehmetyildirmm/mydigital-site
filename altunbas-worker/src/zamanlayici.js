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
  siparisler: 3,
  sorular: 5,
  iadeler: 15,
  kargoFatura: 15,
  stok: 21,
  buybox: 30,
};

/* Ağır işler tek başına çalışır (alt istek ve CPU sınırı). */
export const AGIR = new Set(["stok", "buybox"]);
const TUR_BASINA_HAFIF = 3;

/* DETERMİNİSTİK ÇİZELGE (18.12.2026)
 *
 * Önceki sürüm hangi işin sırasının geldiğini KV'deki `sonCalisma` alanından
 * okuyordu. Bu alan her turda değiştiği için durum belgesi her turda "değişmiş"
 * sayılıyor ve KV'ye yazılıyordu: günde 1.224 yazma, ücretsiz plan sınırı 1.000.
 *
 * Artık sıra doğrudan dakikadan hesaplanır. KV'den hiçbir çizelge bilgisi
 * okunmaz ve yazılmaz; durum belgesi yalnızca GERÇEK veri değiştiğinde veya
 * 15 dakikalık damga turunda yazılır.
 *
 * Kaymalar ve aralıklar, SİPARİŞ kontrolünün hiç aksamaması için seçildi:
 * stok (21 dk, faz 4) ve buybox (30 dk, faz 13) aralıkları 3'ün katı ya da
 * 3'e göre sabit kalıntılı olduğundan, siparişlerin çalıştığı dakikalara
 * (3'ün katları) HİÇBİR ZAMAN düşmezler. Ağır iş alt istek sınırı yüzünden
 * turu tek başına aldığı için bu önemlidir. */
export const FAZ = {
  siparisler: 0,
  sorular: 1,
  iadeler: 2,
  kargoFatura: 8,
  stok: 4,
  buybox: 13,
};

/**
 * Bu dakikada hangi işler çalışmalı?
 * Yalnızca dakikaya bakar; KV durumu gerekmez.
 * sonCalisma verilirse YALNIZCA kesinti sonrası telafi için kullanılır:
 * bir iş kendi aralığının iki katından uzun süredir çalışmadıysa öne alınır.
 */
export function sirasiGelenler(dakika, sonCalisma = {}) {
  const adaylar = [];
  for (const [ad, aralik] of Object.entries(ARALIKLAR)) {
    const faz = FAZ[ad] || 0;
    const sirasi = ((dakika - faz) % aralik + aralik) % aralik === 0;
    const son = sonCalisma[ad];
    const gecen = son == null ? Infinity : dakika - son;
    const telafi = son != null && gecen >= aralik * 2;  /* kesinti sonrası telafi */
    if (sirasi || telafi) adaylar.push({ ad, gecikme: gecen - aralik, aralik });
  }
  if (!adaylar.length) return [];
  adaylar.sort((a, b) => b.gecikme - a.gecikme || a.aralik - b.aralik);
  const agir = adaylar.find((a) => AGIR.has(a.ad));
  const hafifler = adaylar.filter((a) => !AGIR.has(a.ad)).slice(0, TUR_BASINA_HAFIF);
  if (agir && (!hafifler.length || agir.gecikme >= agir.aralik)) return [agir.ad];
  if (hafifler.length) return hafifler.map((a) => a.ad);
  return agir ? [agir.ad] : [];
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
  const ayni = gecmis.find((b) => b.imza === imza);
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
 * alisMaliyeti verilmezse NET KÂR HESAPLANMAZ; sadece brüt katkı döner ve
 * eksik olduğu açıkça belirtilir.
 */
export function buyboxDegerlendir({ bizimFiyat, buyboxFiyat, komisyonOrani, alisMaliyeti = null, kargoMaliyeti = 0 }) {
  if (!bizimFiyat || !buyboxFiyat) return { hesaplanamadi: "fiyat eksik" };
  const hedef = buyboxFiyat - 1; // buybox'ın 1 TL altı
  const k = (komisyonOrani || 0) / 100;

  const brutSimdi = bizimFiyat * (1 - k) - kargoMaliyeti;
  const brutHedef = hedef * (1 - k) - kargoMaliyeti;
  const sonuc = {
    bizimFiyat, buyboxFiyat, onerilenFiyat: hedef,
    indirimTL: Math.round((bizimFiyat - hedef) * 100) / 100,
    indirimYuzde: Math.round(((bizimFiyat - hedef) / bizimFiyat) * 10000) / 100,
    brutKatkiSimdi: Math.round(brutSimdi * 100) / 100,
    brutKatkiHedef: Math.round(brutHedef * 100) / 100,
    brutKayipAdetBasi: Math.round((brutSimdi - brutHedef) * 100) / 100,
    uyari: "Fiyat düşürmek buybox kazanmayı garanti etmez: satıcı puanı, termin, iptal oranı ve kargo performansı da etkiler.",
  };
  if (alisMaliyeti == null) {
    sonuc.netKar = null;
    sonuc.netKarNotu = "Alış maliyeti girilmediği için NET KÂR HESAPLANMADI. Maliyet olmadan 'kârlı' denemez.";
    return sonuc;
  }
  const netSimdi = brutSimdi - alisMaliyeti;
  const netHedef = brutHedef - alisMaliyeti;
  sonuc.netKarSimdi = Math.round(netSimdi * 100) / 100;
  sonuc.netKarHedef = Math.round(netHedef * 100) / 100;
  sonuc.netMarjHedefYuzde = Math.round((netHedef / hedef) * 10000) / 100;
  sonuc.zararaGirerMi = netHedef < 0;
  if (netHedef < 0) sonuc.tavsiye = "ZARARINA SATIŞ — bu fiyata inilmemeli.";
  else if (netHedef < netSimdi * 0.5) sonuc.tavsiye = "Kâr yarıdan fazla eriyor, dikkatli değerlendir.";
  else sonuc.tavsiye = "Kâr marjı korunuyor.";
  return sonuc;
}
