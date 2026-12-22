/* ================================================================
 * MOBİL VERİ KÖPRÜSÜ — Mehmet Bey 19.12.2026 onayı
 *
 * TEK İŞİ: personel kayıtlarını, görev özetlerini, çalışma durumlarını ve
 * işlem geçmişini mobil uygulamaya taşımak. Başka HİÇBİR ŞEY yapmaz.
 *
 * GÜVENLİK SINIRLARI (hepsi bu dosyada zorlanır):
 *  - YALNIZCA TEK KV KAYDI yazar: "mobil:ozet". Başka anahtar YOK.
 *  - R2'ye erişimi YOKTUR: hiçbir R2 bağlamasına referans vermez. Testi bu
 *    dosyada R2 bağlama adlarını arar; bu yüzden adları burada YAZILMAZ.
 *  - Fiyat, stok, sipariş, ilan, reklam, iade ve müşteri mesajı DEĞİŞTİREMEZ;
 *    öyle bir alanı kabul bile etmez (beyaz liste dışı alan reddedilir).
 *  - Boyut, biçim, tazelik ve tekrar gönderim denetlenir.
 *  - Cloudflare Access ayarlarına dokunmaz; genel Bypass politikası YOKTUR.
 *  - İki jetonlu üretim kapısı ve onaylı içerik bilet sistemi KORUNUR;
 *    bu köprü onların yerine GEÇMEZ, onlara dokunmaz.
 * ================================================================ */

export const KOPRU_ANAHTARI = "mobil:ozet";
export const KOPRU_AZAMI_BAYT = 60 * 1024;      /* 60 KB */
export const KOPRU_AZAMI_PERSONEL = 25;
export const KOPRU_AZAMI_GOREV = 60;
export const KOPRU_TAZELIK_MS = 15 * 60 * 1000; /* 15 dakika */
export const KOPRU_TEKRAR_MS = 20 * 60 * 1000;  /* aynı içerik 20 dk içinde yeniden yazılmaz */

const DURUMLAR = new Set(["iyi", "bekle", "kotu", "notr"]);
const GOREV_DURUMLARI = new Set(["bekliyor", "onay", "calisiyor", "tamamlandi", "hata", "tamam"]);

/* Beyaz liste: SADECE bu alanlar geçer. Fiyat/stok/sipariş alanı adı
   gönderilse bile buraya giremez, sessizce DÜŞMEZ — istek REDDEDİLİR. */
const PERSONEL_ALANLARI = new Set([
  "kod", "unvan", "ekip", "durum", "durumYazi", "sonGorev", "sonCalisma",
  "gorevKaydi", "bugunku", "ciktili", "kendiGorevi", "saat",
  "bilgisayaraBagliMi", "gorevTanimi", "veriKaynaklari",
]);
/* 19.12.2026: "cikti" ve "kaynak" eklendi. Nedeni: Mehmet Bey mobil gorev
   SONUCLARINI ayrintili gormek istedi, ama kopru yalnizca baslik ve durum
   tasiyordu; telefonda sonuc alani HER ZAMAN bos gorunurdu.
   cikti buyuk olabilir (Genel Mudur'un 19.12 ciktisi ~6 KB idi), bu yuzden
   gorev basina KIRPILIR ve kirpildigi ACIKCA yazilir. */
const GOREV_ALANLARI = new Set(["id", "personel", "personelAd", "baslik", "durum",
                                "tarih", "cikti", "kaynak"]);
/* Gorev basina cikti siniri. Toplam yuk zaten KOPRU_AZAMI_BAYT ile sinirli;
   bu, tek bir devasa ciktinin butun yuku yemesini onler. */
export const KOPRU_AZAMI_CIKTI = 3500;
const KOK_ALANLARI = new Set([
  "uretilme", "personel", "gorevler", "gorevSayaci",
  "bugunCalisan", "kendiGoreviOlan", "bilgisayaraBagli",
  "bekleyenGorev", "onayBekleyen", "toplamPersonel",
  "hbBuybox",   /* yalniz Hepsiburada Buybox tur OZETI; hbDenetle alan alan suzer */
]);

const HB_SAYILAR = ["taranan", "toplam", "kazandik", "yakin", "geride", "listedeYok"];
const HB_LISTELER = ["enYakin", "enGeride"];
export const HB_BAYAT_MS = 6 * 3600 * 1000;

/* Hata metni (string) ya da temiz blok doner. Bilinmeyen alan REDDEDILIR. */
function hbDenetle(h) {
  const nesne = (v) => v && typeof v === "object" && !Array.isArray(v);
  if (!nesne(h)) return "hbBuybox nesne olmali";
  const izinli = ["olcum", ...HB_SAYILAR, ...HB_LISTELER];
  if (Object.keys(h).some((a) => !izinli.includes(a))) return "hbBuybox alani izinli degil";
  const t = new Date(String(h.olcum || ""));
  if (Number.isNaN(t.getTime()) || t.getTime() - Date.now() > 120000) return "hbBuybox olcum zamani gecersiz";
  const temiz = { olcum: t.toISOString() };
  for (const a of HB_SAYILAR) {
    const n = h[a];
    if (!Number.isInteger(n) || n < 0 || n > 100000) return `hbBuybox sayisi gecersiz: ${a}`;
    temiz[a] = n;
  }
  if (temiz.taranan > temiz.toplam) return "hbBuybox kapsami tutarsiz";
  for (const a of HB_LISTELER) {
    const l = h[a] ?? [];
    if (!Array.isArray(l) || l.length > 5) return `hbBuybox listesi en fazla 5: ${a}`;
    temiz[a] = [];
    for (const x of l) {
      if (!nesne(x) || Object.keys(x).some((y) => !["sku", "bizim", "kazanan", "farkYuzde"].includes(y))
          || !/^HBC[0-9A-Z]{5,20}$/.test(x.sku)
          || ![x.bizim, x.kazanan].every((n) => Number.isFinite(n) && n > 0)
          || !Number.isFinite(x.farkYuzde)) return `hbBuybox satiri gecersiz: ${a}`;
      temiz[a].push({ sku: x.sku, bizim: x.bizim, kazanan: x.kazanan, farkYuzde: x.farkYuzde });
    }
  }
  return temiz;
}

function metin(v, azami) {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") return undefined;      /* undefined = GEÇERSİZ */
  return v.length > azami ? v.slice(0, azami) : v;
}
function tamSayi(v, azami) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > azami) return undefined;
  return Math.floor(n);
}

/** Yükü alan alan denetler. Hata varsa SEBEBİYLE reddeder. */
export function kopruYukDenetle(yuk) {
  if (!yuk || typeof yuk !== "object" || Array.isArray(yuk)) {
    return { hata: "yuk bir nesne olmali" };
  }
  for (const ad of Object.keys(yuk)) {
    if (!KOK_ALANLARI.has(ad)) return { hata: `izin verilmeyen alan: ${ad}` };
  }
  /* TAZELİK: eski kayıt anlık çalışma gibi gösterilemez. */
  const u = new Date(String(yuk.uretilme || ""));
  if (Number.isNaN(u.getTime())) return { hata: "uretilme zamani gecersiz (ISO 8601 bekleniyor)" };
  const fark = Date.now() - u.getTime();
  if (fark > KOPRU_TAZELIK_MS) return { hata: `yuk cok eski (${Math.floor(fark / 60000)} dk)` };
  if (fark < -120000) return { hata: "uretilme zamani gelecekte" };

  if (!Array.isArray(yuk.personel)) return { hata: "personel bir dizi olmali" };
  if (yuk.personel.length > KOPRU_AZAMI_PERSONEL) {
    return { hata: `en fazla ${KOPRU_AZAMI_PERSONEL} personel` };
  }
  const kodlar = new Set();
  const personel = [];
  for (const p of yuk.personel) {
    if (!p || typeof p !== "object") return { hata: "personel ogesi nesne olmali" };
    for (const ad of Object.keys(p)) {
      if (!PERSONEL_ALANLARI.has(ad)) return { hata: `personel alani izinli degil: ${ad}` };
    }
    const kod = metin(p.kod, 40);
    if (!kod) return { hata: "personel kodu zorunlu" };
    if (kodlar.has(kod)) return { hata: `tekrar eden personel kodu: ${kod}` };
    kodlar.add(kod);
    if (p.durum !== undefined && p.durum !== null && !DURUMLAR.has(p.durum)) {
      return { hata: `gecersiz durum: ${p.durum}` };
    }
    const kayit = tamSayi(p.gorevKaydi, 100000);
    const bugunku = tamSayi(p.bugunku, 100000);
    const ciktili = tamSayi(p.ciktili, 100000);
    if (kayit === undefined || bugunku === undefined || ciktili === undefined) {
      return { hata: `sayisal alan gecersiz: ${kod}` };
    }
    let kaynaklar = null;
    if (p.veriKaynaklari !== undefined && p.veriKaynaklari !== null) {
      if (!Array.isArray(p.veriKaynaklari) || p.veriKaynaklari.length > 12) {
        return { hata: `veriKaynaklari dizi olmali, en fazla 12: ${kod}` };
      }
      kaynaklar = p.veriKaynaklari.map((x) => metin(x, 60)).filter((x) => typeof x === "string");
    }
    personel.push({
      kod, unvan: metin(p.unvan, 80) ?? null, ekip: metin(p.ekip, 30) ?? null,
      durum: p.durum ?? "notr", durumYazi: metin(p.durumYazi, 40) ?? null,
      sonGorev: metin(p.sonGorev, 140) ?? null, sonCalisma: metin(p.sonCalisma, 40) ?? null,
      gorevKaydi: kayit, bugunku, ciktili,
      kendiGorevi: p.kendiGorevi === true, saat: metin(p.saat, 40) ?? null,
      bilgisayaraBagliMi: p.bilgisayaraBagliMi === true,
      gorevTanimi: metin(p.gorevTanimi, 220) ?? null,
      veriKaynaklari: kaynaklar,
    });
  }

  if (!Array.isArray(yuk.gorevler)) return { hata: "gorevler bir dizi olmali" };
  if (yuk.gorevler.length > KOPRU_AZAMI_GOREV) {
    return { hata: `en fazla ${KOPRU_AZAMI_GOREV} gorev` };
  }
  const gorevler = [];
  for (const g of yuk.gorevler) {
    if (!g || typeof g !== "object") return { hata: "gorev ogesi nesne olmali" };
    for (const ad of Object.keys(g)) {
      if (!GOREV_ALANLARI.has(ad)) return { hata: `gorev alani izinli degil: ${ad}` };
    }
    if (g.durum !== undefined && g.durum !== null && !GOREV_DURUMLARI.has(g.durum)) {
      return { hata: `gecersiz gorev durumu: ${g.durum}` };
    }
    /* cikti nesne de olabilir, metin de. Ikisini de JSON'a cevirip kirpiyoruz:
       mobil taraf dallandir() ile okur, kirpilmissa bunu kullaniciya SOYLER. */
    let cikti = null;
    if (g.cikti !== undefined && g.cikti !== null) {
      let ham;
      try { ham = typeof g.cikti === "string" ? g.cikti : JSON.stringify(g.cikti); }
      catch { ham = null; }
      if (ham === null) {
        cikti = { kirpildi: true, not: "Sonuc alani cozulemedi; panelden bakin." };
      } else if (ham.length > KOPRU_AZAMI_CIKTI) {
        cikti = {
          kirpildi: true,
          tamBoyut: ham.length,
          not: "Sonuc bu ekran icin uzun. Ilk " + KOPRU_AZAMI_CIKTI
             + " karakter gosteriliyor; tamami panelde.",
          parca: ham.slice(0, KOPRU_AZAMI_CIKTI),
        };
      } else {
        cikti = typeof g.cikti === "string" ? g.cikti : g.cikti;
      }
    }
    gorevler.push({
      id: metin(g.id, 90) ?? null, personel: metin(g.personel, 40) ?? null,
      personelAd: metin(g.personelAd, 80) ?? null, baslik: metin(g.baslik, 160) ?? null,
      durum: g.durum ?? "bekliyor", tarih: metin(g.tarih, 40) ?? null,
      kaynak: metin(g.kaynak, 24) ?? null,
      ...(cikti !== null ? { cikti } : {}),
    });
  }

  const sayac = {};
  if (yuk.gorevSayaci && typeof yuk.gorevSayaci === "object") {
    for (const [ad, deg] of Object.entries(yuk.gorevSayaci)) {
      if (!GOREV_DURUMLARI.has(ad)) return { hata: `gecersiz sayac anahtari: ${ad}` };
      const n = tamSayi(deg, 100000);
      if (n === undefined) return { hata: `gecersiz sayac degeri: ${ad}` };
      sayac[ad] = n;
    }
  }
  const sayi = (v) => { const n = tamSayi(v, 100000); return n === undefined ? null : n; };
  const temiz = {
    uretilme: u.toISOString(),
    personel, gorevler, gorevSayaci: sayac,
    toplamPersonel: sayi(yuk.toplamPersonel) ?? personel.length,
    bugunCalisan: sayi(yuk.bugunCalisan),
    kendiGoreviOlan: sayi(yuk.kendiGoreviOlan),
    bilgisayaraBagli: sayi(yuk.bilgisayaraBagli),
    bekleyenGorev: sayi(yuk.bekleyenGorev),
    onayBekleyen: sayi(yuk.onayBekleyen),
  };
  if (yuk.hbBuybox !== undefined && yuk.hbBuybox !== null) {
    const hb = hbDenetle(yuk.hbBuybox);
    if (typeof hb === "string") return { hata: hb };
    temiz.hbBuybox = hb;
  }
  const bayt = new TextEncoder().encode(JSON.stringify(temiz)).length;
  if (bayt > KOPRU_AZAMI_BAYT) return { hata: `yuk cok buyuk: ${bayt} bayt` };
  return { temiz, bayt };
}

async function ozet(metinVeri) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(metinVeri));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Köprü yazması. YALNIZCA mobil:ozet anahtarına yazar.
 * Aynı içerik 20 dakika içinde yeniden gönderilirse YAZMAZ — gereksiz KV
 * yazmasını önler (Mehmet Bey: "Gereksiz KV yazmaları önlensin").
 */
export async function mobilOzetYaz(env, args = {}) {
  if (!env.DURUM) return { hata: "KV baglantisi yok" };
  const denetim = kopruYukDenetle(args && args.yuk);
  if (denetim.hata) return { hata: denetim.hata, yazildi: false };

  const govde = JSON.stringify(denetim.temiz);
  const yeniOzet = await ozet(govde);

  let onceki = null;
  try { onceki = await env.DURUM.get(KOPRU_ANAHTARI, { type: "json" }); } catch { onceki = null; }
  if (onceki && onceki.ozet === yeniOzet) {
    const gecen = Date.now() - new Date(onceki.yazilma || 0).getTime();
    if (gecen >= 0 && gecen < KOPRU_TEKRAR_MS) {
      return {
        yazildi: false, sebep: "icerik degismedi, gereksiz KV yazmasi onlendi",
        oncekiYazilma: onceki.yazilma, bayt: denetim.bayt,
      };
    }
  }
  const kayit = { ozet: yeniOzet, yazilma: new Date().toISOString(), veri: denetim.temiz };
  try {
    await env.DURUM.put(KOPRU_ANAHTARI, JSON.stringify(kayit));
  } catch (e) {
    return { hata: `KV yazilamadi: ${String(e && e.message || e)}`, yazildi: false };
  }
  return {
    yazildi: true, anahtar: KOPRU_ANAHTARI, bayt: denetim.bayt,
    personel: denetim.temiz.personel.length, gorev: denetim.temiz.gorevler.length,
    yazilma: kayit.yazilma,
    not: "Yalnizca mobil:ozet anahtarina yazildi. R2'ye, diger KV kayitlarina, "
       + "fiyat/stok/siparis/ilan/reklam/iade verisine DOKUNULMADI.",
  };
}

/** Buybox ekrani icin HB blogu. Yas, AKTARIM degil OLCUM zamanindan hesaplanir. */
export async function mobilHbOku(env) {
  let hb = null;
  try { hb = (await env.DURUM.get(KOPRU_ANAHTARI, { type: "json" }))?.veri?.hbBuybox; } catch { hb = null; }
  if (!hb) return null;
  const gecen = Date.now() - new Date(hb.olcum).getTime();
  return { ...hb, bayat: !(gecen <= HB_BAYAT_MS) };
}

/** Mobil uygulamanın okuduğu hâli. Bayatsa UYARI ile döner. */
export async function mobilOzetOku(env) {
  if (!env.DURUM) return { yok: true, sebep: "KV baglantisi yok" };
  let kayit = null;
  try { kayit = await env.DURUM.get(KOPRU_ANAHTARI, { type: "json" }); } catch { kayit = null; }
  if (!kayit || !kayit.veri) return { yok: true, sebep: "panel anlik goruntusu olusturulmadi" };
  const yasDk = Math.floor((Date.now() - new Date(kayit.yazilma).getTime()) / 60000);
  /* Kopru SAATLIK kosar. Bayatlik esigi 95 dakika: ucuncu tur kacirilinca
     uyarir. 19.12'de 4 saat/3 saat ayari iki guncelleme ARASINDA bayat
     gosteriyordu; Mehmet Bey hakli olarak tutarsizligi bildirdi. */
  const { hbBuybox: _hb, ...ofisVerisi } = kayit.veri;   /* HB yalniz buybox.oku ucundan doner */
  return {
    ...ofisVerisi,
    guncellemeZamani: kayit.yazilma,
    yasDakika: yasDk,
    /* Eski kayit ANLIK CALISMA gibi gosterilmez: arayuz bu bayrakla uyarir. */
    bayat: yasDk > 95,
    bayatUyarisi: yasDk > 95
      ? `Personel verisi ${yasDk} dakikadir guncellenmedi. Anlik calisma durumu DEGILDIR.`
      : null,
  };
}
