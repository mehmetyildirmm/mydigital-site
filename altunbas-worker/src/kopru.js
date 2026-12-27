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
  "ek",         /* mobil BekoBot paketi; ekDenetle suzer */
]);

const HB_SAYILAR = ["taranan", "yanitlanan", "kazandik", "yakin", "geride", "listedeYok"];
const HB_LISTELER = ["enYakin", "enGeride"];
export const HB_BAYAT_MS = 6 * 3600 * 1000;   /* gunduz tarama araligi 3 saat: iki tur kacirma */
export const HB_UYARI = "Hepsiburada özeti geçersiz olduğu için aktarılmadı.";

/* Temiz blok ya da null. Gerekce DONDURULMEZ: girdi/deger sizmaz.
   Toplamlar yalniz AYNI turun gruplarindan hesaplanir; olcum = en eski grup. */
function hbDenetle(h) {
  const nesne = (v) => v && typeof v === "object" && !Array.isArray(v);
  const yalniz = (v, alanlar) => nesne(v) && Object.keys(v).every((a) => alanlar.includes(a));
  const tam = (n, alt = 0) => Number.isInteger(n) && n >= alt && n <= 100000;
  if (!yalniz(h, ["tur", "aktifKatalog", "gruplar", ...HB_LISTELER])) return null;
  if (!tam(h.tur, 1) || !tam(h.aktifKatalog, 1)) return null;
  if (!Array.isArray(h.gruplar) || !h.gruplar.length || h.gruplar.length > 40) return null;
  const temiz = { tur: h.tur, aktifKatalog: h.aktifKatalog };
  for (const a of HB_SAYILAR) temiz[a] = 0;
  const gorulen = new Set();
  const zamanlar = [];
  for (const g of h.gruplar) {
    if (!yalniz(g, ["tur", "grup", "olcum", ...HB_SAYILAR])) return null;
    if (g.tur !== h.tur || !tam(g.grup) || gorulen.has(g.grup)) return null;
    gorulen.add(g.grup);
    const t = typeof g.olcum === "string" ? Date.parse(g.olcum) : NaN;
    if (!Number.isFinite(t) || t - Date.now() > 120000) return null;
    zamanlar.push(t);
    if (!HB_SAYILAR.every((a) => tam(g[a]))) return null;
    if (g.yanitlanan > g.taranan
        || g.kazandik + g.yakin + g.geride + g.listedeYok !== g.yanitlanan) return null;
    for (const a of HB_SAYILAR) temiz[a] += g[a];
  }
  if (temiz.taranan > temiz.aktifKatalog) return null;
  temiz.olcum = new Date(Math.min(...zamanlar)).toISOString();
  temiz.sonOlcum = new Date(Math.max(...zamanlar)).toISOString();
  for (const a of HB_LISTELER) {
    const l = h[a] ?? [];
    if (!Array.isArray(l) || l.length > 5) return null;
    temiz[a] = [];
    for (const x of l) {
      if (!yalniz(x, ["tur", "sku", "sira", "bizim", "kazanan", "farkYuzde"])) return null;
      const sira = x.sira ?? null;
      if (x.tur !== h.tur || (sira !== null && !tam(sira, 1))
          || typeof x.sku !== "string" || !/^HBC[0-9A-Z]{5,20}$/.test(x.sku)
          || ![x.bizim, x.kazanan].every((n) => Number.isFinite(n) && n > 0)
          || !Number.isFinite(x.farkYuzde)) return null;
      temiz[a].push({ sku: x.sku, sira, bizim: x.bizim, kazanan: x.kazanan, farkYuzde: x.farkYuzde });
    }
  }
  return temiz;
}

/* EK PAKET: HB satistaki ilanlar (stok kodu:oran:fiyat:kampanya:bitis), HB satici oturumu, gunluk satis satirlari.
   Metin bloklari betikle uretilir ve SHA-256 ilk 16 hanesiyle gelir; aktarim
   sirasinda tek karakter bile bozulursa blok REDDEDILIR ve onceki korunur. */
export const EK_AZAMI_BAYT = 12 * 1024;
const EK_BICIM = {
  hb: /^([0-9A-Za-z_.\-]{1,40}:(\d{1,2}(\.\d{1,2})?)?:\d+(\.\d{1,2})?(:\d+(\.\d{1,2})?:\d{4}-\d\d-\d\d)?(;|$))*$/,
  satis: /^T:(\d{4}-\d\d-\d\d(,\d+(\.\d{1,2})?){14}(;|(?=\|)))*\|H:(\d{4}-\d\d-\d\d(,\d+(\.\d{1,2})?){8}(;|$))*$/,
  urun: /^T:([0-9A-Za-z_.\-]{1,40},\d{4}-\d\d-\d\d,\d+,\d+(\.\d{1,2})?,[01](;|(?=\|)))*\|H:([0-9A-Za-z_.\-]{1,40},\d{4}-\d\d-\d\d,\d+,\d+(\.\d{1,2})?,[0-3](;|$))*$/,
};
const EK_ALANLAR = { urun: ["veri", "ozet", "bas", "tyBas", "tyBit", "hbBas", "hbBit", "tyOkunma", "hbOkunma"], hb: ["veri", "ozet", "okunma", "komisyonOkunma"], satis: ["veri", "ozet", "tyOkunma", "hbOkunma", "hbBas", "hbBit"],
  oturum: ["durum", "olcum", "tarayici", "icDurum", "icOlcum"] };
const tarihMi = (v) => v == null || (typeof v === "string" && v.length <= 32 && Number.isFinite(Date.parse(v)));

export async function ekDenetle(ek) {
  const temiz = {}, red = [];
  if (!ek || typeof ek !== "object" || Array.isArray(ek)) return { temiz, red: ["ek"] };
  for (const [ad, b] of Object.entries(ek)) {
    const alanlar = EK_ALANLAR[ad];
    let tamam = !!alanlar && !!b && typeof b === "object" && !Array.isArray(b)
      && Object.keys(b).every((a) => alanlar.includes(a));
    if (tamam && ad === "oturum") {
      tamam = /^[a-z\-]{1,40}$/.test(b.durum ?? "") && !!b.olcum && tarihMi(b.olcum) && tarihMi(b.icOlcum)
        && [null, undefined, "Chrome", "uygulama içi"].includes(b.tarayici)
        && [null, undefined, "kapali", "acik"].includes(b.icDurum);
    } else if (tamam) {
      tamam = typeof b.veri === "string" && b.veri.length <= EK_AZAMI_BAYT && EK_BICIM[ad].test(b.veri)
        && (await ozet(b.veri)).slice(0, 16) === b.ozet
        && ["okunma", "komisyonOkunma", "tyOkunma", "hbOkunma", "hbBas", "hbBit", "bas", "tyBas", "tyBit"].every((a) => tarihMi(b[a]));
    }
    if (tamam) temiz[ad] = b; else red.push(ad);
  }
  return { temiz, red };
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
  const boy = (v) => new TextEncoder().encode(JSON.stringify(v)).length;
  const bayt = boy(temiz);
  if (bayt > KOPRU_AZAMI_BAYT) return { hata: `yuk cok buyuk: ${bayt} bayt` };
  /* HB istege baglidir: hatasi personel/gorev aktarimini DUSURMEZ. */
  if (yuk.hbBuybox !== undefined && yuk.hbBuybox !== null) {
    let hb = null;
    try { hb = hbDenetle(yuk.hbBuybox); } catch { hb = null; }
    const ekli = hb && { ...temiz, hbBuybox: hb };
    if (ekli && boy(ekli) <= KOPRU_AZAMI_BAYT) return { temiz: ekli, bayt: boy(ekli) };
    const isaretli = { ...temiz, hbGecersiz: true };
    const sigar = boy(isaretli) <= KOPRU_AZAMI_BAYT;
    return { temiz: sigar ? isaretli : temiz, bayt: sigar ? boy(isaretli) : bayt, hbUyari: HB_UYARI };
  }
  return { temiz, bayt };
}

async function ozet(metinVeri) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(metinVeri));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Yalniz ek paketi gunceller. Personel/gorev verisine ve onun yazilma zamanina
    DOKUNMAZ; boylece eski ofis verisi taze gibi gorunmez. */
async function ekYaz(env, y) {
  const gecen = Date.now() - Date.parse(y.uretilme ?? "");
  if (!(gecen <= KOPRU_TAZELIK_MS && gecen >= -120000)) return { hata: "uretilme zamani gecersiz veya eski", yazildi: false };
  let onceki = null;
  try { onceki = await env.DURUM.get(KOPRU_ANAHTARI, { type: "json" }); } catch { onceki = null; }
  if (!onceki?.veri) return { hata: "once tam kopru turu gerekli", yazildi: false };
  const { temiz, red } = await ekDenetle(y.ek);
  const uyari = red.length ? { ekUyari: "Ek paket reddedildi: " + red.join(", ") } : {};
  const ek = { ...(onceki.veri.ek ?? {}), ...temiz };
  if (JSON.stringify(ek) === JSON.stringify(onceki.veri.ek ?? {})) {
    return { yazildi: false, sebep: "ek degismedi", kabul: Object.keys(temiz), ...uyari };
  }
  const veri = { ...onceki.veri, ek };
  if (new TextEncoder().encode(JSON.stringify(veri)).length > KOPRU_AZAMI_BAYT) return { hata: "yuk cok buyuk", yazildi: false };
  try { await env.DURUM.put(KOPRU_ANAHTARI, JSON.stringify({ ...onceki, veri })); }
  catch (e) { return { hata: `KV yazilamadi: ${String(e?.message || e)}`, yazildi: false }; }
  return { yazildi: true, anahtar: KOPRU_ANAHTARI, kabul: Object.keys(temiz), ...uyari };
}

/**
 * Köprü yazması. YALNIZCA mobil:ozet anahtarına yazar.
 * Aynı içerik 20 dakika içinde yeniden gönderilirse YAZMAZ — gereksiz KV
 * yazmasını önler (Mehmet Bey: "Gereksiz KV yazmaları önlensin").
 */
export async function mobilOzetYaz(env, args = {}) {
  if (!env.DURUM) return { hata: "KV baglantisi yok" };
  const y = args && args.yuk;
  if (y && typeof y === "object" && y.ek && Object.keys(y).every((k) => k === "uretilme" || k === "ek")) {
    return ekYaz(env, y);
  }
  const denetim = kopruYukDenetle(args && args.yuk);
  if (denetim.hata) return { hata: denetim.hata, yazildi: false };

  let onceki = null;
  try { onceki = await env.DURUM.get(KOPRU_ANAHTARI, { type: "json" }); } catch { onceki = null; }

  /* Gonderilmeyen veya reddedilen ek bloklari onceki kayittan KORUNUR. */
  const ekSonuc = args.yuk.ek === undefined || args.yuk.ek === null ? { temiz: {}, red: [] } : await ekDenetle(args.yuk.ek);
  const ek = { ...(onceki?.veri?.ek ?? {}), ...ekSonuc.temiz };
  if (ek.urun && new TextEncoder().encode(JSON.stringify({ ...denetim.temiz, ek })).length > KOPRU_AZAMI_BAYT) delete ek.urun;
  if (Object.keys(ek).length) {
    const ekli = { ...denetim.temiz, ek };
    const boyut = new TextEncoder().encode(JSON.stringify(ekli)).length;
    if (boyut <= KOPRU_AZAMI_BAYT) { denetim.temiz = ekli; denetim.bayt = boyut; }
    else ekSonuc.red.push("boyut");
  }
  if (ekSonuc.red.length) denetim.ekUyari = "Ek paket reddedildi: " + ekSonuc.red.join(", ");

  const govde = JSON.stringify(denetim.temiz);
  const yeniOzet = await ozet(govde);

  if (onceki && onceki.ozet === yeniOzet) {
    const gecen = Date.now() - new Date(onceki.yazilma || 0).getTime();
    if (gecen >= 0 && gecen < KOPRU_TEKRAR_MS) {
      return {
        yazildi: false, sebep: "icerik degismedi, gereksiz KV yazmasi onlendi",
        oncekiYazilma: onceki.yazilma, bayt: denetim.bayt,
        ...(denetim.hbUyari ? { hbUyari: denetim.hbUyari } : {}),
        ...(denetim.ekUyari ? { ekUyari: denetim.ekUyari } : {}),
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
    ...(denetim.hbUyari ? { hbUyari: denetim.hbUyari } : {}),
    ...(denetim.ekUyari ? { ekUyari: denetim.ekUyari } : {}),
    ek: Object.keys(denetim.temiz.ek ?? {}),
    personel: denetim.temiz.personel.length, gorev: denetim.temiz.gorevler.length,
    yazilma: kayit.yazilma,
    not: "Yalnizca mobil:ozet anahtarina yazildi. R2'ye, diger KV kayitlarina, "
       + "fiyat/stok/siparis/ilan/reklam/iade verisine DOKUNULMADI.",
  };
}

/** Buybox ekrani icin HB blogu. Yas, AKTARIM degil OLCUM zamanindan hesaplanir. */
export async function mobilHbOku(env) {
  let veri = null;
  try { veri = (await env.DURUM.get(KOPRU_ANAHTARI, { type: "json" }))?.veri; } catch { veri = null; }
  if (veri?.hbGecersiz) return { gecersiz: true, uyari: HB_UYARI };
  const hb = veri?.hbBuybox;
  if (!hb) return null;
  const gecen = Date.now() - new Date(hb.olcum).getTime();
  return { ...hb, bayat: !(gecen <= HB_BAYAT_MS), eksik: hb.yanitlanan < hb.aktifKatalog };
}

/** Mobil BekoBot paketi: yalniz buybox.oku ucundan doner. */
export async function mobilEkOku(env) {
  try { return (await env.DURUM.get(KOPRU_ANAHTARI, { type: "json" }))?.veri?.ek ?? {}; } catch { return {}; }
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
  const { hbBuybox: _hb, hbGecersiz: _hbg, ek: _ek, ...ofisVerisi } = kayit.veri;   /* HB yalniz buybox.oku ucundan doner */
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
