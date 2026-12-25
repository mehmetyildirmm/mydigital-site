/**
 * ALTUNBAŞ AI OFFICE — pazaryeri okuma servisi (Cloudflare Worker)
 *
 * Ne yapar:
 *   - Trendyol (ve ileride Hepsiburada) satıcı API'sinden SADECE OKUMA yapar.
 *   - Claude'a uzak MCP sunucusu olarak bağlanır (özel bağlantı).
 *   - Cron ile saatlik kendi kontrolünü yapar, durumu KV'ye yazar.
 *   - Bağlantı durumu, son başarılı kontrol, hata kayıtları ve bildirim
 *     geçmişini KV'de tutar; aynı bildirimi tekrar tekrar üretmez.
 *
 * Güvenlik:
 *   - API anahtarları Cloudflare Secrets'ta durur, kodda YOKTUR.
 *   - Her istek MCP_TOKEN ile doğrulanır; token yoksa 401.
 *   - Yazma yapan hiçbir uç nokta yoktur. IZINLI_UCLAR beyaz listesi dışındaki
 *     her adres, yöntem, parametre ve gövde baştan reddedilir (varsayılan: reddet).
 */

import { ARALIKLAR, sepetDakikasi, sirasiGelenler, ONEM, bildirimGonderilsinMi, buyboxDegerlendir } from "./zamanlayici.js";
/* Hepsiburada SIT (test) — TAMAMEN AYRI modül, salt okunur, ayrı beyaz liste.
   Trendyol akışına hiçbir noktada karışmaz. */
import { medyaListe, medyaBilgi, medyaOku, medyaOzet, medyaButunluk, medyaAnahtarDenetle,
         MedyaRed, MEDYA_IZINLI_ONEKLER, medyaIndir } from "./medya.js";
import { hbBaglantiTesti, hbSiparisler, hbSiparisDetay, hbListeler, hbListeSku,
         hbKategoriler, hbYapilandirildi, hbEksikSecretlar, hbTestSiparisiOlustur, hbCanliBaglantiTesti, hbCanliYapilandirildi, hbCanliEksikSecretlar,
  hbCanliIadeler, hbCanliSiparisler, hbCanliListeler,
  hbCanliBuybox, hbCanliSorular,
  hbCanliPaketler, hbCanliPaketDetay, hbCanliSiparisDetay,
} from "./hepsiburada.js";
import { uygulamaIstegi, accessTakimAlani } from "./uygulama.js";
import { tyMcpYaniti } from "./tyayikla.js";
import { firsatYaz, firsatOku, firsatRet } from "./firsatlar.js";
import { firsatlariIsle, firsatBildirimiOnayla, firsatListesi, bildirimMetni, bildirimImzasi, katalogSayfasi, buyboxYazmaButcesi } from "./buyboxfirsat.js";
import { buyboxHaritaGuncelle } from "./buyboxozet.js";
import { sepette365Adimi, sepette365Ozeti, sepette365Urunler } from "./sepette365.js";
import { mobilOzetYaz } from "./kopru.js";
import { kuyrukOku, kuyrukIsle } from "./islem.js";
import { uretimIstegi, uretimOtoDenetim, uretimBiletUret } from "./uretim.js";

const TY_BASE = "https://api.trendyol.com/integration";
const TY_GW = "https://apigw.trendyol.com/integration";

/* ---------- yardımcılar ---------- */

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

function sabitKarsilastir(a, b) {
  // zamanlama saldırısına karşı sabit süreli karşılaştırma
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let fark = 0;
  for (let i = 0; i < a.length; i++) fark |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return fark === 0;
}

function yetkiVar(request, env) {
  const h = request.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  return env.MCP_TOKEN && sabitKarsilastir(token, env.MCP_TOKEN);
}

function tyBasliklar(env) {
  const auth = btoa(`${env.TY_API_KEY}:${env.TY_API_SECRET}`);
  return {
    Authorization: `Basic ${auth}`,
    "User-Agent": `${env.TY_SELLER_ID} - SelfIntegration`,
    Accept: "application/json",
  };
}

/* ---------- Güvenlik kapısı: BEYAZ LİSTE ----------
 * Varsayılan REDDET. Sadece aşağıda tek tek tanımlanmış salt-okunur uç
 * noktalar ve HTTP yöntemleri geçer. Listede olmayan her adres, her yöntem,
 * her sorgu parametresi ve her durum değeri reddedilir.
 * Yasak kelime araması YOK: "Created" gibi geçerli bir sipariş durumu
 * artık okuma sorgusunu engellemez, çünkü durum değerleri de beyaz listede.
 */

const IZINLI_SUNUCULAR = new Set(["api.trendyol.com", "apigw.trendyol.com"]);

/* Sipariş durumu olarak kabul edilen değerler (Trendyol paket durumları). */
const IZINLI_DURUMLAR = new Set([
  "Created", "Picking", "Invoiced", "Shipped", "Delivered",
  "Cancelled", "UnPacked", "AtCollectionPoint", "Returned", "UnDelivered",
]);

const IZINLI_UCLAR = [
  {
    ad: "siparisler",
    yontem: "GET",
    kalip: /^\/integration\/order\/sellers\/\d+\/orders$/,
    /* page: salt okunur sayfalama. 18.12.2026 canlı testinde tablo_siparisler
       bu yüzden hiç çalışmıyordu (kapı doğru davranıp reddediyordu). Sayı
       olarak doğrulanır; yöntem GET, yol ve diğer parametre kısıtları aynen
       durur, yazma uçları hâlâ beyaz listede YOKTUR. */
    parametreler: { page: "sayi", size: "sayi", status: "durumListesi", startDate: "sayi", endDate: "sayi" },
  },
  {
    ad: "iadeler",
    yontem: "GET",
    kalip: /^\/integration\/order\/sellers\/\d+\/claims$/,
    parametreler: { page: "sayi", size: "sayi" },
  },
  {
    /* Ürün Filtreleme V1 — 15.10.2026'dan beri kullanım dışına alınıyor,
       günde üç kez HTTP 426 veriyor. Yedek olarak duruyor. */
    ad: "urunler-v1",
    yontem: "GET",
    kalip: /^\/integration\/product\/sellers\/\d+\/products$/,
    parametreler: { page: "sayi", size: "sayi" },
  },
  {
    /* Ürün Filtreleme V2 (onaylı) — SALT OKUNUR GET. Yazma uçları
       (v2/products POST, *-bulk-update, price-and-inventory, archive-state,
       unlock, DELETE) beyaz listede YOKTUR ve engellidir. */
    ad: "urunler-v2",
    yontem: "GET",
    kalip: /^\/integration\/product\/sellers\/\d+\/products\/approved$/,
    parametreler: { page: "sayi", size: "sayi", barcode: "metin", productMainId: "metin" },
  },
  {
    ad: "urunler-v2-onaysiz",
    yontem: "GET",
    kalip: /^\/integration\/product\/sellers\/\d+\/products\/unapproved$/,
    parametreler: { page: "sayi", size: "sayi" },
  },
  {
    ad: "urun-v2-tek",
    yontem: "GET",
    kalip: /^\/integration\/product\/sellers\/\d+\/product\/[A-Za-z0-9._-]{1,64}$/,
    parametreler: {},
  },
  {
    ad: "sorular",
    yontem: "GET",
    kalip: /^\/integration\/qna\/sellers\/\d+\/questions\/filter$/,
    parametreler: { size: "sayi" },
  },
  {
    ad: "buybox",
    yontem: "POST",
    /* Okuma amaçlı tek POST. Gövdesi yalnızca barkod listesi olabilir;
       govdeDenetle bunu ayrıca doğrular. Fiyat/stok alanı içeremez. */
    kalip: /^\/integration\/product\/sellers\/\d+\/products\/buybox-information$/,
    parametreler: {},
    govde: "barkodListesi",
  },
];

function parametreGecerli(tur, deger) {
  if (tur === "sayi") return /^\d{1,20}$/.test(deger);
  if (tur === "metin") return /^[A-Za-z0-9._-]{1,64}$/.test(deger);
  if (tur === "durumListesi") {
    const parcalar = deger.split(",");
    if (parcalar.length === 0 || parcalar.length > IZINLI_DURUMLAR.size) return false;
    return parcalar.every((p) => IZINLI_DURUMLAR.has(p.trim()));
  }
  return false;
}

/* Buybox gövdesi: sadece {barcodes: [...]} olabilir, başka alan olamaz. */
function govdeDenetle(tur, govde) {
  if (tur !== "barkodListesi") return "gövde türü tanınmıyor";
  if (!govde || typeof govde !== "object" || Array.isArray(govde)) return "gövde nesne değil";
  const anahtarlar = Object.keys(govde);
  if (anahtarlar.length !== 1 || anahtarlar[0] !== "barcodes") return "gövdede yalnızca barcodes olabilir";
  const b = govde.barcodes;
  if (!Array.isArray(b) || b.length === 0 || b.length > 10) return "barcodes 1-10 öğelik dizi olmalı";
  if (!b.every((x) => typeof x === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(x))) return "barkod biçimi geçersiz";
  return null;
}

/* Tek kapı: her Trendyol isteği buradan geçer. */
function kapiDenetle(url, yontem, govde) {
  let u;
  try { u = new URL(url); } catch { return { hata: "adres çözümlenemedi" }; }
  if (u.protocol !== "https:") return { hata: "yalnızca https" };
  if (!IZINLI_SUNUCULAR.has(u.hostname)) return { hata: `sunucu izinli değil: ${u.hostname}` };

  const uc = IZINLI_UCLAR.find((x) => x.yontem === yontem && x.kalip.test(u.pathname));
  if (!uc) return { hata: `izin verilmeyen uç nokta veya yöntem: ${yontem} ${u.pathname}` };

  for (const [ad, deger] of u.searchParams.entries()) {
    const tur = uc.parametreler[ad];
    if (!tur) return { hata: `izin verilmeyen parametre: ${ad}` };
    if (!parametreGecerli(tur, deger)) return { hata: `parametre değeri geçersiz: ${ad}` };
  }

  if (uc.govde) {
    const g = govdeDenetle(uc.govde, govde);
    if (g) return { hata: `gövde reddedildi: ${g}` };
  } else if (govde !== undefined) {
    return { hata: "bu uç nokta gövde kabul etmez" };
  }

  return { uc: uc.ad };
}

/* ---------- Geçici hata için yeniden deneme ----------
 * Trendyol ara sıra 426/429/5xx döndürüyor (ağ geçidi kaynaklı).
 * Sadece GET yeniden denenir (POST tekrarlanmaz). En fazla 2 ek deneme,
 * aradaki bekleme artar. API limitlerini zorlamamak için toplam 3 isteği aşmaz.
 */
const GECICI_KODLAR = new Set([426, 429, 500, 502, 503, 504]);
const BEKLEMELER = [600, 1500];

async function tyIstek(env, url, { yontem = "GET", govde } = {}) {
  const izin = kapiDenetle(url, yontem, govde);
  if (izin.hata) return { hata: izin.hata, engellendi: true };

  const basliklar = govde === undefined
    ? tyBasliklar(env)
    : { ...tyBasliklar(env), "content-type": "application/json" };
  const secenek = { method: yontem, headers: basliklar };
  if (govde !== undefined) secenek.body = JSON.stringify(govde);

  let son = null;
  const toplam = yontem === "GET" ? BEKLEMELER.length + 1 : 1;
  for (let deneme = 0; deneme < toplam; deneme++) {
    if (deneme > 0) await new Promise((x) => setTimeout(x, BEKLEMELER[deneme - 1]));
    let r;
    try {
      r = await fetch(url, secenek);
    } catch (e) {
      son = { durum: 0, veri: null, ham: String(e).slice(0, 200), deneme: deneme + 1 };
      continue;
    }
    const metin = await r.text();
    let veri = null;
    try { veri = JSON.parse(metin); } catch { /* json degil */ }
    son = { durum: r.status, veri, ham: veri ? null : metin.slice(0, 400), deneme: deneme + 1 };
    if (!GECICI_KODLAR.has(r.status)) return son;
  }
  return { ...son, geciciHata: true };
}

const tyGet = (env, url) => tyIstek(env, url, { yontem: "GET" });

/* ---------- KV: durum, hata ve bildirim geçmişi ---------- */

async function kvOku(env, anahtar, varsayilan = null) {
  if (!env.DURUM) return varsayilan;
  const v = await env.DURUM.get(anahtar, "json");
  return v === null || v === undefined ? varsayilan : v;
}
/* GERÇEK KV YAZMA SAYACI (18.12.2026)
   Tahmin değil ölçüm: her put sayılır, günlük toplam durum belgesinde tutulur
   ve sistem_durumu ile raporlanır. Gün İstanbul saatine göre döner. */
let turYazma = 0;
export function yazmaSayaciSifirla() { turYazma = 0; }
export function turYazmaSayisi() { return turYazma; }

async function kvYaz(env, anahtar, deger) {
  if (!env.DURUM) return;
  turYazma++;
  await env.DURUM.put(anahtar, JSON.stringify(deger));
}

function istanbulGunu(simdi = new Date()) {
  return new Date(simdi.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
}
/**
 * Başarılı bir MCP çağrısını kaydeder — ama yalnızca GEREKİYORSA.
 *
 * KV günlük 1.000 yazma sınırı vardır; her MCP çağrısında yazmak bu bütçeyi
 * tüketirdi. Bu yüzden yalnızca şu iki durumda yazılır:
 *   - "mcp" kaynaklı, henüz çözülmemiş bir hata kaydı duruyorsa, VEYA
 *   - son başarı damgası 10 dakikadan eskiyse (damga tazeliğini korumak için).
 */
async function mcpBasariKaydet(env) {
  try {
    const durum = await kvOku(env, "durum", {});
    const hatalar = Array.isArray(durum.hatalar) ? durum.hatalar : [];
    const sonBasari = (durum.isBasari || {}).mcp;
    const sonBasariMs = sonBasari ? Date.parse(sonBasari) : 0;
    const simdi = Date.now();

    const cozulmemisVar = hatalar.some((h) => {
      if (!h || h.kaynak !== "mcp") return false;
      const t = Date.parse(h.zaman);
      return Number.isFinite(t) && !(sonBasariMs && sonBasariMs > t);
    });
    if (!cozulmemisVar && sonBasariMs && simdi - sonBasariMs < 600_000) return;

    const yeni = { ...durum, isBasari: { ...(durum.isBasari || {}), mcp: new Date(simdi).toISOString() } };
    if (yeni.ardisikHata && yeni.ardisikHata.mcp) {
      yeni.ardisikHata = { ...yeni.ardisikHata, mcp: 0 };
    }
    await kvYaz(env, "durum", yeni);
  } catch {
    /* Başarı damgası yazılamazsa istek yine de başarılıdır: yutulur. */
  }
}

async function hataKaydet(env, kaynak, mesaj) {
  const liste = await kvOku(env, "hatalar", []);
  liste.unshift({ zaman: new Date().toISOString(), kaynak, mesaj: String(mesaj).slice(0, 300) });
  await kvYaz(env, "hatalar", liste.slice(0, 50));
}

/* ---------- Trendyol okuma işlevleri ---------- */

const S = (env) => env.TY_SELLER_ID;

async function siparisler(env, { durum, baslangic, bitis, adet = 50 } = {}) {
  const p = new URLSearchParams({ size: String(Math.min(adet, 200)) });
  if (durum) p.set("status", durum);
  if (baslangic) p.set("startDate", String(baslangic));
  if (bitis) p.set("endDate", String(bitis));
  return tyGet(env, `${TY_BASE}/order/sellers/${S(env)}/orders?${p}`);
}

async function iadeler(env, { adet = 50 } = {}) {
  return tyGet(env, `${TY_BASE}/order/sellers/${S(env)}/claims?size=${Math.min(adet, 200)}`);
}

/* Ürün okuma: önce Product V2 (onaylı ürünler), olmazsa V1'e düşer.
 * V1 servisi 15.10.2026'dan beri günde üç kez HTTP 426 (UPGRADE_REQUIRED)
 * veriyor; V2 bu kesintiden etkilenmiyor. İkisi de SALT OKUNUR GET.
 * V2 yanıtı beklenmedik gelirse V1'e düşülür, böylece hiçbir veri kaybolmaz.
 */
async function urunler(env, { sayfa = 0, adet = 200, surum } = {}) {
  const boyut = Math.min(adet, 200);
  /* CANLI TESTTE ÖLÇÜLDÜ (17.12.2026): V2 servisi size=200'ü kabul etmiyor,
     size=100 ve size=50 çalışıyor. 200 istendiğinde sessizce V1'e düşülüyordu
     ve V1 de günde üç kez 426 verdiği için stok işi boşa gidiyordu. */
  const v2Boyut = Math.min(boyut, 100);
  if (surum !== "v1") {
    const r2 = await tyGet(env,
      `${TY_GW}/product/sellers/${S(env)}/products/approved?page=${sayfa}&size=${v2Boyut}`);
    if (r2.durum === 200 && r2.veri && Array.isArray(r2.veri.content)) {
      return { ...r2, surum: "v2" };
    }
    /* V2 neden düştüğünü KAYDET. 18.12.2026 06:00 turunda sessizce V1'e
       düşülmüştü ve sebebi hiçbir yere yazılmadığı için tespit edilemedi. */
    const tani = {
      zaman: new Date().toISOString(), sayfa, istenenBoyut: v2Boyut,
      durum: r2.durum, hata: r2.hata || null,
      govdeBasi: typeof r2.ham === "string" ? r2.ham.slice(0, 200) : null,
      icerikTipi: r2.veri ? typeof r2.veri : "yok",
      contentDizi: Array.isArray(r2.veri?.content),
    };
    await v2TaniKaydet(env, tani);
    /* surum "v2" istendiyse yedeğe DÜŞÜLMEZ: çağıran eksik olduğunu görsün. */
    if (surum === "v2") return { ...r2, surum: "v2", v2Tani: tani };
    const r1 = await tyGet(env,
      `${TY_BASE}/product/sellers/${S(env)}/products?page=${sayfa}&size=${boyut}`);
    return { ...r1, surum: "v1", yedekKullanildi: true, v2Tani: tani };
  }
  const r1 = await tyGet(env,
    `${TY_BASE}/product/sellers/${S(env)}/products?page=${sayfa}&size=${boyut}`);
  return { ...r1, surum: "v1" };
}

/* V2 düşüşlerinin son 20 kaydı. KV yazma kotasını korumak için yalnızca
   gerçekten düşüş olduğunda yazar; normal turlarda hiç yazmaz. */
async function v2TaniKaydet(env, tani) {
  try {
    const l = await kvOku(env, "v2tani", []);
    l.unshift(tani);
    await kvYaz(env, "v2tani", l.slice(0, 20));
  } catch (_) { /* teşhis kaydı asıl işi durdurmaz */ }
}

async function sorular(env, { adet = 50 } = {}) {
  // Önce yeni ağ geçidi, olmazsa eski taban adres denenir.
  const yollar = [
    `${TY_GW}/qna/sellers/${S(env)}/questions/filter?size=${adet}`,
    `${TY_BASE}/qna/sellers/${S(env)}/questions/filter?size=${adet}`,
  ];
  const denemeler = [];
  for (const u of yollar) {
    const c = await tyGet(env, u);
    denemeler.push({ adres: u, durum: c.durum, hata: c.hata });
    if (c.durum === 200) return { ...c, denemeler };
  }
  return { durum: 0, veri: null, denemeler, not: "QnA servisine ulaşılamadı" };
}

async function buybox(env, { barkodlar = [] } = {}) {
  // Trendyol buybox servisi barkodları gruplar halinde ister (10'ar).
  const sonuc = [];
  for (let i = 0; i < barkodlar.length; i += 10) {
    const grup = barkodlar.slice(i, i + 10);
    const r = await tyIstek(env, `${TY_GW}/product/sellers/${S(env)}/products/buybox-information`,
      { yontem: "POST", govde: { barcodes: grup } });
    sonuc.push({ grup, durum: r.durum, veri: r.veri, ham: r.ham, hata: r.hata });
    if (i + 10 < barkodlar.length) await new Promise((x) => setTimeout(x, 350));
  }
  return { gruplar: sonuc };
}

/* Medya envanteri. Her sistem_durumu cagrisinda 2.893 nesneyi listelememek icin
   sonuc 15 dakika KV'de tutulur. Listeleme Class B islemidir; 3 sayfa = 3 islem,
   aylik 10.000.000 limitin yaninda ihmal edilebilir. */
async function medyaDurum(env) {
  if (!env.MEDYA) {
    return { baglanti: "yok", not: "R2 baglamasi (MEDYA) tanimli degil." };
  }
  const taban = {
    baglanti: "bagli", kova: "altunbas-medya",
    erisim: "SALT OKUNUR, token dogrulamali",
    izinliOnekler: MEDYA_IZINLI_ONEKLER,
    not: "Yazma ve silme ucu YOKTUR. Herkese acik erisim ve r2.dev YOKTUR.",
  };
  const onbellek = await kvOku(env, "medya:envanter3", null);
  if (onbellek && Date.now() - new Date(onbellek.zaman).getTime() < 15 * 60_000) {
    return { ...taban, envanter: { ...onbellek, onbellekten: true } };
  }
  try {
    const ozet = await medyaOzet(env);
    const env2 = {
      zaman: new Date().toISOString(),
      toplamNesne: ozet.toplamNesne,
      toplamMB: Number((ozet.toplamBayt / 1024 / 1024).toFixed(1)),
      onekler: Object.fromEntries(
        Object.entries(ozet.onekler).map(([k, v]) => [k, v.nesne])),
      ucretsizKatman: ozet.ucretsizKatman,
      beklenen: { "urun-fotograflari/": 2885, "kurumsal/logolar/": 2,
                  "kurumsal/bekobot/": 1, "kurumsal/tasarim-referanslari/": 3,
                  "raporlar/": 2, toplam: 2893 },
    };
    env2.sayimDogrulamasi = env2.toplamNesne === 2893
      ? "SAYI TAM (2893) — bu yalnizca kac nesne oldugunu soyler, bozuk olup olmadigini DEGIL"
      : `SAYI FARKI: beklenen 2893, bulunan ${env2.toplamNesne}`;

    /* BÜTÜNLÜK: nesne SAYISI ile dosya BÜTÜNLÜĞÜ ayrı doğrulanır.
       Sayı eşleşmesi bir dosyanın bozuk olmadığını KANITLAMAZ. */
    try {
      const b = await medyaButunluk(env);
      env2.butunluk = {
        ...b,
        beklenenOzet: "73c88eb1a630205b77fa60e7b1b2760e4855dcf892ab8e9dc697e80c726fcd0d",
        sonuc: b.topluOzet === "73c88eb1a630205b77fa60e7b1b2760e4855dcf892ab8e9dc697e80c726fcd0d"
          ? "TUM DOSYALAR BAYT BAYT AYNI"
          : "OZET UYUSMUYOR — en az bir dosya farkli veya eksik",
        kapsam: "2.893 nesnenin TAMAMI. Tek dosya ornegi DEGIL.",
      };
    } catch (e) {
      env2.butunluk = { sonuc: "HESAPLANAMADI", sebep: String(e && e.message || e).slice(0, 140) };
    }

    /* BAĞLANTI TESTİ: gerçek bir ürün fotoğrafını R2'den oku.
       En çok satan ürünümüz CEG 7304 X espresso makinesi. Gövde indirilir,
       ilk baytları JPEG imzasıyla karşılaştırılır. Dosya kaydedilmez. */
    try {
      const t0 = Date.now();
      const deneme = "urun-fotograflari/8690842569821_1.jpg";
      const o = await env.MEDYA.get(deneme);
      if (!o) {
        env2.baglantiTesti = { anahtar: deneme, sonuc: "BULUNAMADI" };
      } else {
        const ab = await o.arrayBuffer();
        const b = new Uint8Array(ab.slice(0, 3));
        const jpeg = b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
        env2.baglantiTesti = {
          anahtar: deneme, sonuc: jpeg ? "BAŞARILI" : "BOZUK",
          bayt: ab.byteLength, sureMs: Date.now() - t0,
          imza: jpeg ? "JPEG (FF D8 FF)" : "tanınmadı",
          urun: "Beko CEG 7304 X CaffeExperto — 90 günde 79 satış",
          not: "Salt okuma. Dosya değiştirilmedi, kopyalanmadı, kaydedilmedi.",
        };
      }
    } catch (e) {
      env2.baglantiTesti = { sonuc: "HATA", sebep: String(e && e.message || e).slice(0, 120) };
    }
    await kvYaz(env, "medya:envanter3", env2);
    return { ...taban, envanter: { ...env2, onbellekten: false } };
  } catch (e) {
    return { ...taban, envanter: { hata: String(e && e.message || e).slice(0, 160) } };
  }
}

async function saglik(env) {
  const t0 = Date.now();
  const c = await siparisler(env, { adet: 1 });
  const durum = await kvOku(env, "durum", {});
  const hatalar = await kvOku(env, "hatalar", []);
  const bildirimler = await kvOku(env, "bildirimler", []);
  const ayrim = hatalariAyir(hatalar, durum, Date.now());
  /* Hepsiburada SIT yoklaması. Her çağrıda ağa çıkmasın diye sonucu 15 dakika
     KV'de tutar; araç listesi tazelenene kadar canlı testin tek yolu bu. */
  let hbYoklama = null;
  if (hbYapilandirildi(env)) {
    const onbellek = await kvOku(env, "hbsit:yoklama", null);
    const taze = onbellek && (Date.now() - new Date(onbellek.zaman).getTime() < 15 * 60_000);
    if (taze) {
      hbYoklama = { ...onbellek, onbellekten: true };
    } else {
      const t = await hbBaglantiTesti(env);
      hbYoklama = { zaman: new Date().toISOString(), ...t, onbellekten: false };
      try { await kvYaz(env, "hbsit:yoklama", hbYoklama); } catch (_) { /* yoklama asıl işi durdurmaz */ }
    }
  }
  return {
    trendyol: { baglanti: c.durum === 200 ? "ok" : "hata", httpDurum: c.durum, sureMs: Date.now() - t0 },
    hepsiburada: {
      /* Eski canlı HB_USER denemesi (kullanıcı adı eksik olduğu için 401 veriyordu). */
      /* 19.12.2026 DUZELTME: burasi env.HB_USER'a bakiyordu. Oyle bir Secret
         YOK; canli kimlikler HB_LIVE_AGENT / HB_LIVE_MERCHANT / HB_LIVE_PASS.
         Bu yuzden canli API 200 dondugu halde panel "yapilandirilmadi" diyordu:
         gercek durumu YANLIS raporluyordu. */
      canli: hbCanliYapilandirildi(env) ? "yapilandirildi" : "yapilandirilmadi",
      canliEksikSecretlar: hbCanliEksikSecretlar(env),
      /* Yeni SIT test bağlantısı — ayrı Secret'lar, salt okunur. */
      sit: hbYapilandirildi(env) ? "yapilandirildi" : "yapilandirilmadi",
      sitEksikSecretlar: hbEksikSecretlar(env),
      not: "SIT test ortamıdır, canlı mağaza verisi DEĞİLDİR.",
      sitYoklama: hbYoklama,
      /* 21.12.2026 — CANLI YOKLAMA SONUCU.
         Yukaridaki "canli: yapilandirildi" alani yalnizca Secret'larin VAR
         oldugunu soyler; baglantinin CALISTIGINI SOYLEMEZ. Mehmet Bey ofiste
         HB'nin aktif gorunmemesini sordugunda sebep buydu: hicbir yerde
         OLCULMUS bir canli durum yoktu. Zamanlayicidaki hbCanli isi 15 dakikada
         bir gercek bir GET yapiyor; sonucu burada aynen raporlaniyor. */
      canliYoklama: (() => {
        if (!hbCanliYapilandirildi(env)) {
          return { durum: "yapilandirilmadi", olculdu: false,
                   not: "Canli kimlikler tanimli degil." };
        }
        const sk = durum.hbCanliSonKontrol || null;
        const yas = sk ? Math.floor((Date.now() - new Date(sk).getTime()) / 60000) : null;
        return {
          durum: durum.hbCanliDurum || "yoklama-bekleniyor",
          olculdu: durum.hbCanliDurum === "ok" || durum.hbCanliDurum === "hata",
          httpDurum: durum.hbCanliHttp ?? null,
          sureMs: durum.hbCanliSureMs ?? null,
          ilan: durum.hbCanliIlan ?? null,
          dogrulananServis: durum.hbCanliDogrulananServis ?? null,
          servisAyrinti: durum.hbCanliServisAyrinti || null,
          sonKontrol: sk,
          sonDeneme: durum.hbCanliSonDeneme || null,
          yasDakika: yas,
          tazelik: yas === null ? "kontrol-yok"
                 : yas <= 20 ? "taze" : yas <= 60 ? "gecikmeli" : "bayat",
          not: durum.hbCanliNot
            || "Yoklama henuz calismadi. Is 15 dakikada bir calisir (faz 7).",
          uyari: "BASARISIZ denemede sonKontrol GUNCELLENMEZ; sonDeneme ayri tutulur. "
               + "dogrulananServis, o turda GERCEKTEN cagrilip 200 donen servis sayisidir, "
               + "dokumante edilmis servis sayisi DEGILDIR.",
        };
      })(),
      /* geriye dönük uyum: panel bu alanı okuyor */
      baglanti: hbCanliYapilandirildi(env)
        ? (hbYapilandirildi(env) ? "canli-ve-sit-hazir" : "canli-hazir")
        : (hbYapilandirildi(env) ? "sit-hazir" : "yapilandirilmadi"),
    },
    /* DERLEME ISARETI (19.12.2026): hangi surumun YAYINDA oldugunu ikimiz de
       gorelim diye. Dagitim gecikmesi ile kod hatasini birbirine karistirmamak
       icin gerekli. Sir degildir; yalnizca yapilandirma ozetidir. */
    sepette365: await sepette365Ozeti(env).catch(() => ({ bagli: false, hata: "ozet-okunamadi" })),
    derleme: {
      isaret: "2026-12-24-sepette365",
      accessYapilandirildi: !!(env.ACCESS_AUD && env.ACCESS_TEAM),
      accessTakimAlani: accessTakimAlani(env) || null,
      sahipEpostasiTanimli: !!env.SAHIP_EPOSTA,
      uygulamaTeshisi: "/uygulama/profil yaniti 'accessBasliklari' alanini iceriyorsa bu surum yayindadir",
    },
    sonBasariliKontrol: durum.sonBasarili || null,
    sonKontrol: durum.sonKontrol || null,
    /* sonHatalar artık YALNIZCA aktif hataları taşır. Daha önce geçmiş
       kayıtları da içerdiği için nöbet ajanı dünün hatasını bugünün hatası
       sanıp turları "hata" damgalıyordu. Geçmiş ayrı alanda. */
    sonHatalar: ayrim.aktif,
    hatalar: {
      aktif: ayrim.aktif,
      cozulen: ayrim.cozulen,
      gecmis: ayrim.gecmis,
      ozet: ayrim.ozet,
    },
    /* 21.12.2026: Buybox firsat isinin SON TURDA NE OLCTUGU burada gorunur.
       Eklenme nedeni: is dagitildi ama bildirim gelmedi ve "firsat yoktu" mu
       yoksa "is calismadi" mi oldugu DISARIDAN ANLASILAMIYORDU. Tahmin etmek
       yerine olculeni yaziyoruz. */
    buyboxFirsat: durum.buyboxSonDilim
      ? {
          ...durum.buyboxSonDilim,
          yorum: durum.buyboxSonDilim.durum && durum.buyboxSonDilim.durum !== "tarandi"
            ? durum.buyboxSonDilim.aciklama
            : durum.buyboxSonDilim.okunan === 0
            ? "Bu turda HIC urun okunamadi — buybox servisi yanit vermemis olabilir."
            : durum.buyboxSonDilim.fiyatsiz > 0 && durum.buyboxSonDilim.fiyatsiz === durum.buyboxSonDilim.okunan
              ? "Urunler okundu ama BIZIM FIYATIMIZ bulunamadi; fiyat olmadan fark hesaplanamaz, bu yuzden firsat uretilemez."
              : durum.buyboxSonDilim.firsat === 0
                ? "Bu DILIMDE %0-5 araliginda firsat yok. Magazanin tamami taranmadi."
                : `Bu dilimde ${durum.buyboxSonDilim.firsat} firsat bulundu.`,
        }
      : { yok: true, yorum: "Buybox firsat isi bu surumle henuz hic calismadi." },
    stok: {
      kritik: durum.stokAz ?? null,
      guvenilir: !!durum.stokGuvenilir,
      kapsam: durum.stokSayfaSayisi
        ? `${durum.stokOkunanSayfa || 0}/${durum.stokSayfaSayisi} sayfa, sürüm ${durum.stokSurum || "?"}`
        : "henüz taranmadı",
      uyari: durum.stokGuvenilir ? null : "Tam tur tamamlanmadı veya yedek servisten okundu — bu sayı TOPLAM DEĞİLDİR.",
    },
    v2Dususleri: (await kvOku(env, "v2tani", [])).slice(0, 5),
    /* GERÇEK KV sayımı — tahmin değil, Worker'ın kendi saydığı put sayısı.
       Bu sayım yalnızca bu Worker'ın yazmalarını kapsar; Cloudflare panelindeki
       hesap geneli sayaçla birebir aynı olmak zorunda değildir. */
    kvKullanim: (() => {
      const g = durum.kvGunluk;
      const bugun = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
      if (!g || g.gun !== bugun) {
        return { gun: bugun, yazma: 0, sinir: 1000, yuzde: 0,
                 not: "Bugün henüz sayım yok (gün İstanbul saatine göre döner)." };
      }
      return { gun: g.gun, yazma: g.yazma, sinir: 1000,
               yuzde: Math.round((g.yazma / 1000) * 100),
               guncellenme: g.guncellenme,
               kaynak: "Worker'ın kendi put sayacı (ölçüm)" };
    })(),
    medya: await medyaDurum(env),
    cizelge: {
      aralikDakika: ARALIKLAR,
      enUzunBeklemeDakika: { siparisler: 2, sorular: 2, iadeler: 4,
                             kargoFatura: 6, stok: 8, buybox: 12 },
      not: "İş sırası KV'den değil dakikadan hesaplanır; kontrol sıklığı KV yazmaya bağlı değildir.",
    },
    sonBildirimler: bildirimler.slice(0, 5),
  };
}

/* Hataları tarihlerine ve işin sonraki başarısına göre üçe ayırır.
 * ÇÖZÜLEN: hatadan SONRA aynı iş başarılı olmuş.
 * AKTİF:   hatadan beri o iş hiç başarılı olmamış — gerçekten bozuk.
 * GEÇMİŞ:  çözülmüş ve 24 saatten eski.
 * Hata günlüğü kendini temizlemeyen dönen bir liste olduğu için bu ayrım
 * olmadan dünün kaydı bugünün arızası gibi okunuyordu. */
function hatalariAyir(hatalar = [], durum = {}, simdi = Date.now()) {
  const basari = durum.isBasari || {};
  const aktif = [], cozulen = [], gecmis = [];
  for (const h of hatalar) {
    const t = new Date(h.zaman).getTime();
    if (!Number.isFinite(t)) continue;
    const b = basari[h.kaynak] ? new Date(basari[h.kaynak]).getTime() : null;
    const dakikaOnce = Math.round((simdi - t) / 60000);
    const kayit = {
      ...h, dakikaOnce,
      sonrakiBasari: basari[h.kaynak] || null,
      ardisikHata: (durum.ardisikHata || {})[h.kaynak] || 0,
    };
    if (b && b > t) {
      (simdi - t > 86_400_000 ? gecmis : cozulen).push(kayit);
    } else {
      aktif.push(kayit);
    }
  }
  return {
    aktif: aktif.slice(0, 10),
    cozulen: cozulen.slice(0, 5),
    gecmis: gecmis.slice(0, 5),
    ozet: aktif.length === 0
      ? `Aktif hata yok. ${cozulen.length} hata çözüldü, ${gecmis.length} kayıt 24 saatten eski.`
      : `${aktif.length} AKTİF hata var: ${[...new Set(aktif.map((x) => x.kaynak))].join(", ")}. Ayrıca ${cozulen.length} çözülmüş kayıt.`,
  };
}

/* ---------- Cron: merkezi zamanlayıcı ---------- */

/* KV yazmayı 1.000/gün sınırında tutmak için: durum sadece GERÇEK VERİ
   değiştiğinde, "son kontrol" damgası ise 15 dakikada bir yazılır.

   DÜZELTME 18.12.2026 — KV TÜKETİMİ
   Önceki sürüm karşılaştırmadan yalnızca sonKontrol ve sonTur alanlarını
   çıkarıyordu. Ama sonCalisma, sonBasarili ve isBasari alanları da HER
   BAŞARILI TURDA değişiyordu; bu yüzden "değişti" neredeyse her zaman doğru
   çıkıyor ve durum belgesi her turda yazılıyordu. Ölçüm: günde 1.224 yazma,
   ücretsiz plan sınırı 1.000. Bu alanlar artık karşılaştırma dışında; yazılan
   belgede yine duruyorlar, sadece tek başlarına yazmayı tetiklemiyorlar. */
const DAMGA_ALANLARI = ["sonKontrol", "sonTur", "sonCalisma", "sonBasarili", "isBasari", "kvGunluk"];

function damgasiz(o) {
  const k = { ...o };
  for (const a of DAMGA_ALANLARI) delete k[a];
  return JSON.stringify(k);
}

async function durumYaz(env, eski, yeni, zorla = false) {
  const degisti = damgasiz(eski) !== damgasiz(yeni);
  if (degisti || zorla) { await kvYaz(env, "durum", yeni); return true; }
  return false;
}

async function bildirimEkle(env, onem, imza, metin) {
  const gecmis = await kvOku(env, "bildirimler", []);
  const karar = bildirimGonderilsinMi(onem, imza, gecmis, Date.now());
  if (!karar.gonder) return { gonderildi: false, sebep: karar.sebep };
  gecmis.unshift({ zaman: new Date().toISOString(), onem, imza, metin });
  await kvYaz(env, "bildirimler", gecmis.slice(0, 200));
  return { gonderildi: true };
}

/* --- tek tek işler. Her biri CPU'yu düşük tutmak için az alan okur. --- */

/* CANLI OLARAK DOĞRULANDI (18.12.2026): Trendyol'un sipariş servisindeki
 * startDate/endDate süzgeci orderDate'e DEĞİL lastModifiedDate'e bakıyor.
 * 16.12'de verilip bugün "UnDelivered" olan bir sipariş, bugünün penceresinde
 * dönüyordu ve "yeni sipariş" diye bildiriliyordu. Satıcı panelinde ise bugün
 * yeni sipariş görünmüyordu — panel haklıydı.
 * Çözüm: pencere lastModifiedDate'e göre çekilir, ama BUGÜN OLUŞAN sipariş
 * orderDate'e göre İSTEMCİ TARAFINDA ayıklanır.
 *
 * 18.12.2026 — KÖK SEBEP BULUNDU.
 * Trendyol'un döndüğü orderDate alanı İstanbul yerel saatini UTC'ymiş gibi
 * yazıyor: orderDate, paketin gerçek oluşma anından TAM +3 SAAT ileride.
 * 6 iptal kaydında ölçüldü, altısında da 2,98-3,00 saat:
 *   11887178365 2,9967 · 11888240972 2,9908 · 11883356621 2,9813
 *   11874640157 2,9914 · 11876193721 2,9997 · 11873926935 2,9998
 * Sonucu: 17.12 saat 21:00-24:00 arasında verilen bir sipariş, orderDate'e
 * göre 18.12 00:00-03:00'e düşüyor ve "BUGÜN VERİLEN SİPARİŞ" sayılıyordu.
 * 18.12 07:15'te gelen "bugün 1 sipariş / 4.562,98 TL" bildiriminin sebebi
 * budur. Gün ilerleyince o sipariş artık değişmediği için lastModifiedDate
 * penceresinden de düştü ve sayı 0'a indi — iki belirti, tek kök sebep.
 *
 * Çözüm: orderDate TEK BAŞINA kullanılmaz. Paketin kendi oluşma kayıtları
 * (originShipmentDate ve packageHistories[0].createdDate) varsa onlar esastır. */

/* ---- TARİH YORUMU — resmî Trendyol dokümanına göre ----
 * Doküman (developers.trendyol.com, getShipmentPackages v2):
 *   "orderDate is in timestamp (milliseconds) format GMT +3,
 *    while createdDate is in GMT format."
 * Yani orderDate İSTANBUL DUVAR SAATİNİN epoch gibi yazılmış hâlidir;
 * createdDate, lastModifiedDate ve claimDate ise GERÇEK GMT'dir.
 *
 * 18.12.2026'da bu hesapta DOĞRULANDI: 6 iptal kaydında
 * orderDate'in ham UTC okunuşu ile createdDate+3 arasındaki fark
 * 1 dakikanın altında (0,0 - 1,1 dk). Sipariş verilme anı ile paket
 * oluşma anı zaten birkaç saniye/dakika aralıklıdır.
 *   11887178365 -0,2 · 11888240972 -0,5 · 11883356621 -1,1
 *   11874640157 -0,5 · 11876193721 -0,0 · 11873926935 -0,0
 *
 * ÖNEMLİ: Sipariş verilme tarihi ile PAKET oluşma tarihi AYNI ŞEY DEĞİLDİR.
 * Gün ayrımı SİPARİŞ tarihine göre yapılır (orderDate), paket tarihine göre
 * değil. Paket, kısmi iptalde yeniden oluşturulabilir (doküman: bir kalem
 * iptal edilirse orderNumber korunur, YENİ id ve kargo barkodu üretilir).
 *
 * UYARI — çelişkili kaynak: bazı üçüncü taraf incelemeleri orderDate'in de
 * gerçek UTC olduğunu iddia ediyor. Bu hesapta ölçüm dokümanı destekliyor,
 * ama yorum DEĞİŞİRSE sessizce yanlış sayarız. Bu yüzden her turda kayma
 * ölçülüp kaydediliyor (bkz. tarihYorumuDenetle). */

/** orderDate'in İstanbul duvar saati okunuşu (ham değer, kaydırma YOK). */
export function siparisDuvarSaati(o) {
  const n = Number(o?.orderDate);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Siparişin GERÇEK UTC anı: duvar saati − 3 saat. */
export function siparisUTC(o) {
  const n = siparisDuvarSaati(o);
  return n ? n - 3 * 3600_000 : 0;
}

/** Siparişin İSTANBUL takvim günü ("YYYY-AA-GG").
 *  Duvar saati epoch'u UTC gibi okunur; ek kaydırma YAPILMAZ. */
export function siparisIstanbulGunu(o) {
  const n = siparisDuvarSaati(o);
  return n ? new Date(n).toISOString().slice(0, 10) : null;
}

/** Bugünün İstanbul gününün DUVAR SAATİ gün başı (orderDate ile aynı çerçeve). */
export function duvarGunBasi(simdi = new Date()) {
  const ist = new Date(simdi.getTime() + 3 * 3600_000);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
}

/** Paketin GMT oluşma anı. Sipariş tarihi DEĞİLDİR; yalnızca denetim için. */
export function paketOlusmaGMT(o) {
  const ekle = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const gecmis = Array.isArray(o?.packageHistories) ? o.packageHistories : [];
  const adaylar = [ekle(o?.originShipmentDate), ...gecmis.map((h) => ekle(h?.createdDate))]
    .filter((n) => n > 0);
  return adaylar.length ? Math.min(...adaylar) : 0;
}

/** Tarih yorumunu her turda sına: orderDate duvar saati ile paket GMT+3
 *  arasındaki fark dakika cinsinden. Doküman doğruysa |fark| küçük olmalı.
 *  Büyürse yorum değişmiş demektir ve BİZE HABER VERİLMELİ. */
export function tarihYorumuDenetle(liste) {
  const farklar = [];
  for (const o of liste || []) {
    const duvar = siparisDuvarSaati(o);
    const paket = paketOlusmaGMT(o);
    if (duvar && paket) farklar.push((duvar - (paket + 3 * 3600_000)) / 60000);
  }
  if (!farklar.length) return null;
  const ort = farklar.reduce((a, b) => a + b, 0) / farklar.length;
  const enBuyuk = Math.max(...farklar.map(Math.abs));
  return {
    orneklem: farklar.length,
    ortalamaDakika: Number(ort.toFixed(2)),
    enBuyukSapmaDakika: Number(enBuyuk.toFixed(2)),
    yorum: enBuyuk <= 30 ? "DOGRULANDI: orderDate GMT+3 duvar saati"
         : Math.abs(ort + 180) <= 30 ? "UYARI: orderDate GERCEK UTC gibi davraniyor — yorum degismis olabilir"
         : "UYARI: beklenmeyen sapma — tarih yorumu elle incelenmeli",
  };
}
const SORUNLU_DURUM = new Set(["UnDelivered", "Cancelled", "Returned", "UnPacked"]);

/* İstanbul'da günün başlangıcı. Önceki kod setUTCHours(0,0,0,0) kullanıyordu;
   bu UTC gece yarısı, yani İstanbul'da 03:00 — gecenin ilk üç saati kaçıyordu. */
function istanbulGunBasi(simdi = new Date()) {
  const ist = new Date(simdi.getTime() + 3 * 3600_000);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 3 * 3600_000;
}

async function isSiparisler(env, d) {
  const gunBasi = istanbulGunBasi();
  const r = await siparisler(env, { baslangic: gunBasi, bitis: Date.now(), adet: 100 });
  if (r.durum !== 200) throw new Error(`siparis HTTP ${r.durum}`);
  const c = r.veri?.content || [];

  /* GÜN AYRIMI — SİPARİŞ tarihine göre, PAKET tarihine göre DEĞİL.
     orderDate İstanbul duvar saatidir; bugünün duvar saati gün başıyla
     karşılaştırılır. Ek kaydırma YAPILMAZ (bkz. tarih yorumu notu). */
  const duvarBasi = duvarGunBasi();
  const olusan = c.filter((o) => siparisDuvarSaati(o) >= duvarBasi);
  const guncellenen = c.filter((o) => {
    const t = siparisDuvarSaati(o);
    return t > 0 && t < duvarBasi;
  });
  const tarihsiz = c.filter((o) => !siparisDuvarSaati(o));
  if (tarihsiz.length) d.tarihsizKayit = tarihsiz.length;

  /* SİPARİŞ ve PAKET AYRI SAYILIR.
     Doküman: orderNumber ana sipariş numarasıdır; aynı seviyedeki id ise o
     sipariş için oluşturulan PAKET'tir. Bir kalem iptal edilirse orderNumber
     korunur, YENİ id ve kargo barkodu üretilir. Yani satır sayısı = PAKET
     sayısıdır; sipariş sayısı için orderNumber'a göre tekilleştirilir. */
  const paketSay = (liste) => liste.length;
  const siparisSay = (liste) => new Set(liste.map((o) => String(o.orderNumber))).size;
  const topla = (liste, alan) =>
    Math.round(liste.reduce((a, o) => a + (Number(o[alan]) || 0), 0) * 100) / 100;

  /* CİRO KALEMLERİ AYRI — tek sayıda toplanmaz. */
  const iptalOlan = olusan.filter((o) => o.status === "Cancelled");
  const iadeOlan = olusan.filter((o) => o.status === "Returned");
  const gecerli = olusan.filter((o) => o.status !== "Cancelled" && o.status !== "Returned");

  d.bugun = {
    gun: istanbulGunu(),
    siparisAdedi: siparisSay(olusan),
    paketAdedi: paketSay(olusan),
    brutCiro: topla(olusan, "grossAmount"),
    iptalTutari: topla(iptalOlan, "grossAmount"),
    iadeTutari: topla(iadeOlan, "grossAmount"),
    netSatis: topla(gecerli, "grossAmount"),
    iptalPaketi: paketSay(iptalOlan),
    iadePaketi: paketSay(iadeOlan),
    not: "brutCiro = iptal ve iade DAHİL tüm paketler. netSatis = iptal ve iade HARİÇ. " +
         "Hiçbiri net kâr değildir: alış maliyeti, kargo ve reklam gideri dahil edilmemiştir. " +
         "Pencerede görünmeyen iptaller ayrı sorguyla izlenir (bugunIptal).",
  };

  d.bugunSiparis = d.bugun.siparisAdedi;
  d.bugunPaket = d.bugun.paketAdedi;
  d.bugunBrutCiro = d.bugun.brutCiro;
  d.bugunNetSatis = d.bugun.netSatis;
  d.bugunCiro = d.bugunBrutCiro;           /* geriye dönük uyum */
  d.bugunGuncellenen = paketSay(guncellenen);
  d.bugunGuncellenenSiparis = siparisSay(guncellenen);
  d.penceredeDonen = c.length;

  /* Tarih yorumu her turda sınanır; değişirse haberimiz olur. */
  const yorum = tarihYorumuDenetle(c);
  if (yorum) {
    d.tarihYorumu = yorum;
    if (yorum.yorum.startsWith("UYARI")) {
      await bildirimEkle(env, ONEM.ONEMLI, `tarih-yorumu-${istanbulGunu()}`,
        `Sipariş tarihi yorumu DEĞİŞMİŞ olabilir: ${yorum.yorum} ` +
        `(ortalama sapma ${yorum.ortalamaDakika} dk, ${yorum.orneklem} kayıt). ` +
        `Gün ayrımı ve günlük ciro etkilenebilir.`);
    }
  }

  /* İZLENEBİLİRLİK: hangi sipariş numaralarının "bugün oluşan" sayıldığını kaydet.
     18.12.2026'da şu oldu: 07:15'te "bugün 1 sipariş / 4562.98 TL" bildirildi,
     16:12'de aynı gün için 0 görünüyordu; iptal sorgusu da boş döndü. Hangi
     siparişin sayıldığı kayıtlı olmadığı için neden kaybolduğu çözülemedi.
     Bundan sonra numaralar kayıtlı: bir numara listeden düşerse görülebilir. */
  const bugunGun = istanbulGunu();
  const nolar = olusan.map((o) => String(o.orderNumber)).sort();
  const onceki = (d.siparisIzi && d.siparisIzi.gun === bugunGun) ? (d.siparisIzi.nolar || []) : [];
  const dusenler = onceki.filter((n) => !nolar.includes(n));
  if (dusenler.length) {
    await bildirimEkle(env, ONEM.ONEMLI, `siparis-dustu-${bugunGun}-${dusenler.join("-")}`,
      `Bugün sayılan sipariş listeden DÜŞTÜ: ${dusenler.join(", ")}. ` +
      `Bugünün sayısı ${onceki.length} iken ${nolar.length} oldu. ` +
      `Sipariş iptal, iade veya başka bir duruma geçmiş olabilir — panelden kontrol edin.`);
  }
  /* Gün içinde düşen numaraları biriktir: aynı gün birden fazla düşüş olabilir. */
  const eskiDusen = (d.siparisIzi && d.siparisIzi.gun === bugunGun && d.siparisIzi.dusenler) || [];
  const tumDusen = eskiDusen.slice();
  for (const n of dusenler) if (!tumDusen.includes(n)) tumDusen.push(n);
  d.siparisIzi = { gun: bugunGun, nolar, dusenler: tumDusen };

  /* YENİ SİPARİŞ: yalnızca bugün OLUŞAN sayısı arttıysa. */
  if (d.bugunSiparis > (d.oncekiSiparis ?? d.bugunSiparis)) {
    await bildirimEkle(env, ONEM.ONEMLI, `yeni-siparis-${bugunGun}-${nolar.join("-")}`,
      `Yeni sipariş geldi. Bugün ${d.bugunSiparis} sipariş / ${d.bugunBrutCiro} TL brüt ciro` +
      (nolar.length ? ` (sipariş no: ${nolar.join(", ")})` : ""));
  }
  d.oncekiSiparis = d.bugunSiparis;

  /* DURUM DEĞİŞİKLİĞİ: eski bir siparişin teslim edilememesi, iptal edilmesi
     veya iade olması operasyonel olarak önemlidir ve "yeni sipariş" DEĞİLDİR.
     Daha önce bu olaylar yeni sipariş diye bildiriliyordu. */
  const sorunlu = guncellenen.filter((o) => SORUNLU_DURUM.has(o.status));
  for (const o of sorunlu) {
    await bildirimEkle(env, ONEM.ONEMLI, `durum-${o.orderNumber}-${o.status}`,
      `Sipariş durumu değişti: ${o.orderNumber} → ${DURUM_TR[o.status] || o.status}. ` +
      `Sipariş tarihi ${gunTRDuvar(siparisDuvarSaati(o))}, tutar ${Number(o.totalPrice) || 0} TL. Bugünkü yeni sipariş DEĞİL.`);
  }
  d.bugunSorunluDurum = sorunlu.length;

  /* ÜÇ OLAY AYRI İZLENİR — yöneticinin kuralı:
       1) YENİ SİPARİŞ        : bugün oluşan
       2) DURUM DEĞİŞİKLİĞİ   : eski sipariş, bugün durumu değişti
       3) İPTAL               : ayrı sorgu gerekir (aşağıdaki isIptaller)
     Üçü tek sayıda toplanmaz; panel ve raporlar üçünü ayrı okur. */
  d.olaylar = {
    gun: bugunGun,
    yeniSiparis: { adet: olusan.length, nolar, brutCiro: d.bugunBrutCiro },
    durumDegisikligi: {
      adet: sorunlu.length,
      nolar: sorunlu.map((o) => String(o.orderNumber)).sort(),
      not: "Eski tarihli siparişlerin bugünkü durum değişikliği. Yeni sipariş DEĞİLDİR."
    },
    not: "İptaller ayrı sorgu ile izlenir; varsayılan sipariş listesinde GÖRÜNMEZLER."
  };

  /* Tarih yorumu denetimi yukarıda (tarihYorumuDenetle) yapılır ve d.tarihDenetimi
     alanına yazılır. Buradaki eski "orderDate kayması" teşhisi, yanlış teoriye
     dayandığı için 18.12.2026'da kaldırıldı. */
}

/* İPTALLER — 18.12.2026'da keşfedildi: iptal edilen siparişler durum
   süzgeci OLMADAN yapılan sorguda HİÇ DÖNMÜYOR. Yani iptaller şimdiye kadar
   tamamen görünmezdi; ciro rakamları iptalleri hiç görmüyordu.
   Bu yüzden ayrı bir iş olarak sorgulanır. */
async function isIptaller(env, d) {
  const bitis = Date.now();
  const baslangic = bitis - 7 * 24 * 3600_000;
  const r = await siparisler(env, { baslangic, bitis, adet: 100, durum: "Cancelled" });
  if (r.durum !== 200) { d.iptalDurum = "erisilemedi"; return; }
  const c = r.veri?.content || [];
  const gunBasi = istanbulGunBasi();
  const bugunIptal = c.filter((o) => {
    /* lastModifiedDate GERCEK GMT'dir: UTC cerceveli gun basiyla karsilastirilir. */
    const t = Number(o.lastModifiedDate) || siparisUTC(o);
    return t >= istanbulGunBasi();
  });
  const tutar = Math.round(bugunIptal.reduce((a, o) => a + (Number(o.totalPrice) || 0), 0) * 100) / 100;
  d.iptalDurum = "ok";
  d.iptal7Gun = c.length;
  d.bugunIptal = { adet: bugunIptal.length, tutar,
    nolar: bugunIptal.map((o) => String(o.orderNumber)).sort() };

  const bugunGun = istanbulGunu();
  const onceki = (d.iptalIzi && d.iptalIzi.gun === bugunGun) ? (d.iptalIzi.nolar || []) : [];
  const yeniIptal = d.bugunIptal.nolar.filter((n) => !onceki.includes(n));
  if (yeniIptal.length) {
    await bildirimEkle(env, ONEM.ONEMLI, `iptal-${bugunGun}-${yeniIptal.join("-")}`,
      `Sipariş İPTAL edildi: ${yeniIptal.join(", ")}. ` +
      `Bugün toplam ${d.bugunIptal.adet} iptal / ${tutar} TL. ` +
      `Bu tutar brüt ciroya DAHİL DEĞİLDİR.`);
  }
  d.iptalIzi = { gun: bugunGun, nolar: d.bugunIptal.nolar };
}

async function isSorular(env, d) {
  const r = await sorular(env, { adet: 50 });
  if (r.durum !== 200) { d.sorularDurum = "erisilemedi"; return; }
  const c = r.veri?.content || [];
  const cevapsiz = c.filter((q) => !q.answer).length;
  d.sorularDurum = "ok"; d.cevapsizSoru = cevapsiz;
  if (cevapsiz > 0) {
    await bildirimEkle(env, ONEM.ACIL, `soru-${cevapsiz}`,
      `${cevapsiz} cevaplanmamış müşteri sorusu var.`);
  }
}

async function isIadeler(env, d) {
  const r = await iadeler(env, { adet: 50 });
  if (r.durum !== 200) throw new Error(`iade HTTP ${r.durum}`);
  const c = r.veri?.content || [];
  d.acikIade = c.length;
  if (c.length > (d.oncekiIade ?? c.length)) {
    await bildirimEkle(env, ONEM.ACIL, `iade-${c.length}`, `Yeni iade talebi geldi. Açık iade: ${c.length}`);
  }
  d.oncekiIade = c.length;
}

async function isKargoFatura(env, d) {
  const r = await siparisler(env, { durum: "Created,Picking", adet: 100 });
  if (r.durum !== 200) throw new Error(`kargo HTTP ${r.durum}${r.hata ? " / " + r.hata : ""}`);
  const c = r.veri?.content || [];
  const faturasiz = c.filter((o) => !o.invoiceLink && !o.invoiceNumber).length;
  d.kargoyaVerilmemis = c.length; d.faturasiz = faturasiz;
  if (c.length > 0) {
    await bildirimEkle(env, ONEM.ONEMLI, `kargo-${c.length}-${faturasiz}`,
      `Kargoya verilmemiş ${c.length} sipariş, faturasız ${faturasiz}.`);
  }
}

async function isStok(env, d) {
  /* 598 ürün tek turda okunmaz (CPU + alt istek sınırı). Her turda bir sayfa.
   * Sayımı panelle AYNI eşleyici ve AYNI kritik tanımı üzerinden yapar;
   * daha önce V1 alan adlarına (p.onSale, p.quantity) bakıyordu ve V2'de
   * bunlar varyantın içinde olduğu için her sayfada 0 buluyordu. */
  const sayfa = (d.stokSayfa || 0);
  const r = await urunler(env, { sayfa, adet: 100 });
  if (r.durum !== 200) throw new Error(`urun HTTP ${r.durum}${r.hata ? " / " + r.hata : ""}`);
  const sayfaSayisi = Math.max(1, r.veri?.totalPages || 1);
  const surum = r.surum || "bilinmiyor";

  /* ESKİ SAYAÇ TEMİZLİĞİ: sürüm veya sayfa sayısı değiştiyse önceki dönemden
   * kalan sayfa sayaçları artık geçersizdir (V1'de 7 sayfa vardı, V2'de 6;
   * 7. sayfanın eski değeri hiç üzerine yazılmayacağı için toplamda kalıyordu).
   * SADECE stok sayaçları sıfırlanır — KV'nin tamamına, hata kayıtlarına,
   * bildirim geçmişine ve görev geçmişine DOKUNULMAZ. */
  const imza = `${surum}:${sayfaSayisi}`;
  if (d.stokImza !== imza) {
    d.stokAzSayfa = {};
    d.stokAz = 0;
    d.stokTamTur = false;
    d.stokImza = imza;
    d.stokSifirlandi = new Date().toISOString();
  }

  const satirlar = [];
  for (const u of (r.veri?.content || [])) {
    for (const s of urunSatirlari(u)) satirlar.push(s);
  }
  // Buybox reuses the already fetched stock pages, without extra API calls.
  const katalog = katalogSayfasi(d.buyboxKatalogTaslak, {
    sayfa, toplamSayfa:sayfaSayisi, toplamUrun:r.veri?.totalElements == null ? null : Number(r.veri.totalElements),
    urunSayisi:r.veri?.content?.length || 0, surum, satirlar
  });
  d.buyboxKatalogTaslak = katalog.taslak;
  if (katalog.bilgi) await kvYaz(env, "barkodBilgi", katalog.bilgi);
  const az = satirlar.filter(KRITIK_STOK).length;
  d.stokAzSayfa = { ...(d.stokAzSayfa || {}), [sayfa]: az };
  /* Yalnızca bu dönemin sayfaları toplanır; aralık dışı eski anahtarlar atılır. */
  d.stokAzSayfa = Object.fromEntries(
    Object.entries(d.stokAzSayfa).filter(([k]) => Number(k) < sayfaSayisi));
  d.stokAz = Object.values(d.stokAzSayfa).reduce((a, b) => a + b, 0);
  d.stokOkunanSayfa = Object.keys(d.stokAzSayfa).length;
  d.stokSayfaSayisi = sayfaSayisi;
  d.stokSurum = surum;
  d.stokYedek = !!r.yedekKullanildi;
  d.stokSayfa = (sayfa + 1) % sayfaSayisi;
  /* Tam tur: bütün sayfalar en az bir kez okunduysa sayı GÜVENİLİR sayılır.
   * Kısmi tarama toplam gibi BİLDİRİLMEZ. */
  if (d.stokOkunanSayfa >= sayfaSayisi) d.stokTamTur = true;
  d.stokGuvenilir = !!d.stokTamTur && !r.yedekKullanildi;

  if (d.stokSayfa === 0 && d.stokAz > 0 && d.stokGuvenilir) {
    await bildirimEkle(env, ONEM.BILGI, `stok-${d.stokAz}`,
      `Stoğu 1-2 kalan ${d.stokAz} varyant var (${sayfaSayisi} sayfanın tamamı tarandı, ${surum}).`);
  }
}

async function isBuybox(env, d) {
  /* 21.12.2026 YENIDEN YAZILDI. Eski surum yalnizca SAYIYORDU ("3 uründe 2.
     siradayiz") ve bildirim imzasi tarama penceresine bagliydi, bu yuzden
     AYNI firsat pencere kaydikca tekrar tekrar bildiriliyordu.
     Artik firsat URUN bazinda cikarilir, parmak izi ile takip edilir ve
     yalnizca DEGISEN firsatlar bildirilir. Fiyat ONERILMEZ, DEGISTIRILMEZ. */

  /* Barkod ve FIYAT bilgisi birlikte tutulur: fiyat olmadan fark hesaplanamaz,
     fark olmadan "firsat" diye bir sey yoktur. */
  /* HER CIKIS YOLU gorunur olmali. 21.12.2026: is calisiyordu ama erken
     cikiyordu ve saglik ucu "hic calismadi" diyordu. Bir isin SESSIZCE
     erken cikmasi, hic calismamasindan daha yaniltici: kimse aramaz. */
  const bitir = (durum, aciklama, ek = {}) => {
    d.buyboxSonDilim = {
      zaman: new Date().toISOString(), durum, aciklama, ...ek,
      not: "Taranan bu DILIMDIR, magazanin tamami DEGIL.",
    };
  };

  const bilgi = await kvOku(env, "barkodBilgi", null);
  const yas = Date.now() - Date.parse(bilgi?.baslangic);
  if (bilgi?.surum !== 2 || !Number.isFinite(yas) || yas > 3 * 3600_000) {
    bitir("katalog-bekleniyor", "Tam stok turundan güncel katalog bekleniyor; eski/eksik önbellek kullanılmadı.",
      {okunanSayfa:d.buyboxKatalogTaslak?.sonraki ?? 0, toplamSayfa:d.stokSayfaSayisi ?? null});
    return;
  }
  const barkodlar = Object.keys(bilgi.urun || {}).sort();
  if (!barkodlar.length) {
    bitir("barkod-yok", "Son tamamlanan stok turunda satışta barkodlu ürün bulunamadı.",
      {barkodKapsamiTam:bilgi.kapsamTam});
    return;
  }
  const sonBarkod = d.buyboxSonBarkod;
  const sonraki = sonBarkod ? barkodlar.findIndex(b => b > sonBarkod) : 0;
  const bas = sonraki < 0 ? 0 : sonraki;
  const dilim = barkodlar.slice(bas, bas + 30);

  const r = await buybox(env, { barkodlar: dilim });

  /* Buybox yanitini, firsat motorunun bekledigi satir bicimine cevir. */
  const satirlar = [];
  for (const g of r.gruplar || []) {
    if (g.durum !== 200) continue;
    for (const b of g.veri?.buyboxInfo || []) {
      if (!dilim.includes(b.barcode)) continue;
      const u = bilgi.urun[b.barcode] || {};
      const bizim = u.fiyat ?? null;
      const stok = u.stok ?? null;
      const bb = Number(b.buyboxPrice) || null;
      satirlar.push({
        barkod: b.barcode, ad: u.ad || null, bizim, buybox: bb,
        sira: Number(b.buyboxOrder) || null,
        fark: bizim != null && bb != null ? Math.round((bizim - bb) * 100) / 100 : null,
        farkYuzde: bizim != null && bb ? Math.round((bizim - bb) / bb * 1000) / 10 : null,
        cokSatici: !!b.hasMultipleSeller,
        ikinciFiyat: b.secondBuyboxPrice ?? null,
        stok, fiyatZamani: u.fiyatZamani ?? null,
      });
    }
  }

  // Duplicate API rows must not inflate the coverage count or emit repeated alerts.
  const benzersiz = [...new Map(satirlar.map(x=>[x.barkod,x])).values()];
  satirlar.length = 0;
  satirlar.push(...benzersiz);
  const gun=istanbulGunu();
  const butce=buyboxYazmaButcesi(d,gun,d.kvGunluk?.gun===gun ? d.kvGunluk.yazma : 0);
  const yaz=async(k,v)=>{
    if (butce.kalan()<1) return false;
    await kvYaz(env,k,v); butce.harca(); return true;
  };
  const sonuc = await firsatlariIsle(env, { satirlar, pazar: "trendyol", yaz });
  // Keep verification in the existing status document, without timestamp-only
  // KV puts per product. Invalid/failed measurements invalidate their slice.
  const olcumler=Object.fromEntries(Object.entries(d.buyboxOlcumler||{}).filter(([k])=>Object.hasOwn(bilgi.urun,k)&&!dilim.includes(k)));
  for (const o of sonuc.olcumler) olcumler[o.barkod]=o;
  d.buyboxOlcumler=olcumler;
  d.buyboxHarita=buyboxHaritaGuncelle(d.buyboxHarita,{satirlar,dilim,katalog:bilgi.urun});

  d.buyboxSonDilim = {
    zaman: new Date().toISOString(),
    durum: satirlar.length === dilim.length ? "tarandi" : satirlar.length ? "kismi" : "yanit-bos",
    aciklama: satirlar.length === dilim.length ? null : "Buybox yanıtı eksik; bu dilimin tamamı taranmadı.",
    katalogZamani:bilgi.zaman,
    toplamBarkod: barkodlar.length,
    /* 21.12.2026: BILINMEYEN KAPSAM "TAM" SAYILMAZ. Cok sayfali okuma
       dagitildiktan sonra onbellek hala tek sayfalik eski kayitti (79 barkod)
       ama kapsam "tam" gorunuyordu, cunku eksik olan alan yoklugunda true
       kabul ediliyordu. Bir bayragin varsayilani, iddia edilen seyin LEHINE
       olmamalidir. */
    barkodKapsamiTam: bilgi.kapsamTam === undefined ? null : bilgi.kapsamTam,
    kapsamUyarisi: bilgi.kapsamTam === false
      ? "Onbellekteki barkod listesi EKSIK; bu sayi magazanin TAMAMI DEGILDIR."
      : bilgi.kapsamTam === undefined
        ? "Bu barkod listesi, kapsam bilgisi TUTULMADAN olusturulmus eski bir "
          + "onbellekten geliyor. Magazanin tamamini kapsayip kapsamadigi "
          + "BILINMIYOR; onbellek yenilendiginde netlesecek."
        : null,
    bas, adet: dilim.length, okunan: satirlar.length,
    /* Fiyati bulunamayan urun sayisi: bu sifirdan buyukse firsat uretilememesi
       "firsat yok" demek DEGILDIR, "hesaplanamadi" demektir. Ikisi karistirilmaz. */
    fiyatsiz: satirlar.filter((x) => x.bizim == null).length,
    buyboxsuz: satirlar.filter((x) => x.buybox == null).length,
    bizde: satirlar.filter((x) => x.sira === 1).length,
    firsat: sonuc.firsat,
    sayimlar: sonuc.sayimlar,
    bildirilen: 0,
    gecmisteZatenBildirilen: 0,
    kapanan: sonuc.kapanan,
    yazmaButcesiBekleyen: sonuc.butceBekleyen,
    ekYazmaButcesiKalan: butce.kalan(),
    bildirilmeyen: sonuc.bildirilmeyen,
    bildirimLimitindenBekleyen: sonuc.bildirimLimitindenBekleyen,
    not: "Taranan bu DILIMDIR, magazanin tamami DEGIL.",
  };
  d.buyboxSonBarkod = dilim.at(-1);

  /* YALNIZCA degisen firsatlar bildirilir; her biri URUNU ADIYLA soyler. */
  for (const f of sonuc.bildirilecek) {
    if (butce.kalan()<2) { d.buyboxSonDilim.yazmaButcesiBekleyen++; continue; }
    const bildirim = await bildirimEkle(
      env, ONEM.ONEMLI, bildirimImzasi(f), bildirimMetni(f));
    /* Gece sessizliği / KV hatası halinde bildirilmiş sayma.
       Tekrar-engellendi: aynı imza bildirim geçmişinde zaten mevcut. */
    if (bildirim.gonderildi || bildirim.sebep === "tekrar-engellendi") {
      if (bildirim.gonderildi) butce.harca();
      await firsatBildirimiOnayla(env, f, Date.now(), yaz);
      if (bildirim.gonderildi) d.buyboxSonDilim.bildirilen++;
      else d.buyboxSonDilim.gecmisteZatenBildirilen++;
    }
  }
}

/* Dışa açık: duman testi her işi sahte fetch ile gerçekten çalıştırabilsin diye.
   18.12.2026'da "siparisKaymasi is not defined" hatası 31 dakika boyunca fark
   edilmedi çünkü hiçbir test iş fonksiyonlarını uçtan uca çalıştırmıyordu. */
/**
 * HEPSIBURADA CANLI YOKLAMASI — 21.12.2026.
 *
 * Mehmet Bey: "Hepsiburada API bagladik diyorsun ama ofiste aktif gorunmuyor."
 * Celiskinin sebebi: HB'nin ofisteki durumu Secret'larin VARLIGINA bakiyordu,
 * canli bir cagriya DEGIL. Trendyol'da "ok / HTTP 200 / son kontrol" varken
 * HB'de yalnizca "yapilandirildi" yaziyordu. Ayrica hbCanliIlan ve
 * hbCanliDogrulananServis alanlarini KV'ye yazan HICBIR SEY yoktu.
 *
 * Bu is GERCEK bir GET yapar (ilan listesi, limit 1 — en ucuz canli kanit)
 * ve OLCULEN durumu KV'ye yazar. Salt okunur; hicbir sey degistirmez.
 */
async function isHbCanli(env, yeni) {
  if (!hbCanliYapilandirildi(env)) {
    yeni.hbCanliDurum = "yapilandirilmadi";
    yeni.hbCanliHttp = null;
    yeni.hbCanliSonKontrol = null;
    yeni.hbCanliNot = "Canli Hepsiburada kimlikleri tanimli degil.";
    return;
  }
  const t0 = Date.now();
  const r = await hbCanliListeler(env, { limit: 1, offset: 0 });
  const sureMs = Date.now() - t0;
  const simdi = new Date().toISOString();

  if (r.hata) {
    yeni.hbCanliDurum = "hata";
    yeni.hbCanliHttp = r.httpDurum ?? null;
    yeni.hbCanliSureMs = sureMs;
    yeni.hbCanliSonDeneme = simdi;
    yeni.hbCanliNot = String(r.hata).slice(0, 160);
    /* sonKontrol'u GUNCELLEME: basarisiz deneme "kontrol edildi" sayilmaz.
       Boylece arayuz veri tazeligini yanlis gostermez. */
    throw new Error(`hbCanli ${r.httpDurum || ""}: ${String(r.hata).slice(0, 100)}`);
  }

  const v = r.veri || {};
  const toplam = typeof v.totalCount === "number" ? v.totalCount : null;
  yeni.hbCanliDurum = "ok";
  yeni.hbCanliHttp = r.httpDurum ?? 200;
  yeni.hbCanliSureMs = sureMs;
  yeni.hbCanliIlan = toplam;
  yeni.hbCanliSonKontrol = simdi;
  yeni.hbCanliSonDeneme = simdi;
  yeni.hbCanliNot = "Canli magaza verisi. Olculen GET yaniti.";
  /* Dogrulanan servis sayisi: bu turda GERCEKTEN cagrilan ve 200 donen servis.
     Dokumante edilmis servis sayisi DEGILDIR. */
  yeni.hbCanliDogrulananServis = 1;
  yeni.hbCanliServisAyrinti = { listeler: { http: r.httpDurum ?? 200, sureMs } };
}

export const ISLER = {
  siparisler: isSiparisler, sorular: isSorular, iadeler: isIadeler,
  kargoFatura: isKargoFatura, stok: isStok, buybox: isBuybox,
  iptaller: isIptaller, hbCanli: isHbCanli,
};

async function turCalistir(env) {
  const simdi = new Date();
  const dakika = Math.floor(simdi.getTime() / 60000);
  /* Sepette365 işi varsa bu dakika yalnız onundur; diğerleri sonraki dakikada telafi edilir.
     İş yoksa ("bekle"/"kapali") normal tur aynen devam eder. */
  if (sepetDakikasi(dakika) && await sepette365Turu(env)) return;
  const d = await kvOku(env, "durum", {});
  const son = d.sonCalisma || {};
  const isler = sirasiGelenler(dakika, son);
  if (!isler.length) return;
  const yeni = { ...d };
  const yeniSon = { ...son };
  for (const is of isler) {
    try {
      await ISLER[is](env, yeni);
      yeni.sonBasarili = simdi.toISOString();
      /* İŞ BAZINDA başarı damgası: bir hatanın çözülüp çözülmediği ancak
         o işin SONRADAN başarılı olmasıyla anlaşılır. */
      yeni.isBasari = { ...(yeni.isBasari || {}), [is]: simdi.toISOString() };
      yeni.ardisikHata = { ...(yeni.ardisikHata || {}), [is]: 0 };
    } catch (e) {
      await hataKaydet(env, is, e.message || e);
      yeni.sonHata = { is, zaman: simdi.toISOString() };
      yeni.isHata = { ...(yeni.isHata || {}), [is]: simdi.toISOString() };
      const ardisik = ((yeni.ardisikHata || {})[is] || 0) + 1;
      yeni.ardisikHata = { ...(yeni.ardisikHata || {}), [is]: ardisik };
      /* GERÇEK KESİNTİ BİLDİRİMİ: tek seferlik takılmayı duyurmaz (yeniden
         deneme mekanizması zaten devrede), ama üst üste 2 tur başarısızsa
         servis gerçekten düşmüştür — gece dahil ACİL olarak bildirilir.
         İmza işin adını taşıdığı için aynı kesinti saatte bir hatırlatılır,
         her dakika tekrarlanmaz. */
      if (ardisik >= 2) {
        await bildirimEkle(env, ONEM.ACIL, `servis-${is}`,
          `SERVİS HATASI: ${is} kontrolü üst üste ${ardisik} turdur başarısız. Son hata: ${String(e.message || e).slice(0, 120)}`);
      }
    }
    yeniSon[is] = dakika;
  }
  yeni.sonCalisma = yeniSon;
  yeni.sonTur = isler.join(",");
  yeni.sonKontrol = simdi.toISOString();

  /* GERÇEK KV SAYIMI: bu turda yapılan yazmalar (hata kaydı, bildirim) + bu
     yazmanın kendisi. Sayım kaybolmasın diye, sayılmamış yazma varsa durum
     belgesi zorla yazılır. Günde ~20 ek yazmaya mal olur, karşılığında
     tahmin yerine ÖLÇÜLEN veri elde ederiz. */
  const gun = istanbulGunu(simdi);
  const onceki = d.kvGunluk && d.kvGunluk.gun === gun ? d.kvGunluk.yazma : 0;
  const sayilmamis = turYazmaSayisi();
  yeni.kvGunluk = { gun, yazma: onceki + sayilmamis + 1, guncellenme: simdi.toISOString() };

  /* 20 dakikada bir damga zorla yazılır; aradaki turlar sadece gerçek veri
     değiştiğinde ya da sayılmamış yazma olduğunda yazar. */
  const zorla = simdi.getUTCMinutes() % 20 === 0 || sayilmamis > 0;
  const yazildi = await durumYaz(env, d, yeni, zorla);
  if (!yazildi) yeni.kvGunluk = d.kvGunluk;   /* yazılmadıysa sayaç ilerlemez */
}

async function sepette365Turu(env) {
  try {
    const r = await sepette365Adimi(env);
    return r.adim !== "bekle" && r.adim !== "kapali";
  } catch (_) { return false; /* adres sızmasın; durum sistem_durumu'nda */ }
}

/* ---------- Satın Alma ve Ürün Portföyü Analizi ----------
 * Stok (varyant bazında), buybox ve satış hızını TEK yerde birleştirir.
 * Panelin ve satın alma raporlarının kaynağı budur.
 *
 * KAPSAM DÜRÜSTLÜĞÜ: her bölümün kendi kapsamı ve "tamam" bayrağı taşınır.
 * Eksik bir bölüm varsa sonuç EKSİK işaretlenir; sayılar toplam gibi sunulmaz.
 *
 * ELDE OLMAYAN VERİLER (bilerek boş): alış maliyeti, kargo gideri, gerçek net
 * kârlılık, yorum/favori/puan sayıları, Hepsiburada canlı rakip fiyatı, Akakçe.
 * Bunlar uydurulmaz; eksikNedenleri alanında neden eksik oldukları yazılır.
 */
async function satisHizi(env, { gun = 90 } = {}) {
  const bitis = Date.now();
  const baslangic = bitis - gun * 86400000;
  const t = await tabloSiparisler(env, { baslangic, bitis });
  const sayac = {};          /* barkod -> {adet, ciro, sonSatis} */
  for (const o of (t.satirlar || [])) {
    /* İptal ve iade edilenler satış sayılmaz. */
    if (o.durum === "Cancelled" || o.durum === "Returned") continue;
    for (const b of (o.barkodlar || [])) {
      const k = sayac[b.barkod] || { adet: 0, ciro: 0, sonSatis: null };
      k.adet += Number(b.adet) || 0;
      k.ciro += Number(b.tutar) || 0;
      if (!k.sonSatis || o.siparisDamga > k.sonSatis) k.sonSatis = o.siparisDamga;
      sayac[b.barkod] = k;
    }
  }
  return { gun, kapsam: t.kapsam, tamam: t.tamam, siparisSayisi: (t.satirlar || []).length, sayac };
}

const ONCELIK = {
  1: "1 - ACİL", 2: "2 - YÜKSEK", 3: "3 - ORTA", 4: "4 - DÜŞÜK", 5: "5 - ALMA",
};

async function tabloAnaliz(env, { satisGun = 30, dilim = null, dilimBoyu = 120, satirsiz = false } = {}) {
  /* ALT İSTEK BÜTÇESİ (Cloudflare: çağrı başına 50)
     stok 6 sayfa + buybox 25 grup + satış (14 günlük dilim başına ~1) = güvenli.
     satisGun büyüdükçe dilim sayısı artar; 56 gün üstü bütçeyi zorlar. */
  const st = await tabloStok(env);
  const bb = await tabloBuybox(env, { enFazla: 400, hazirStok: st });
  const sh = await satisHizi(env, { gun: Math.min(satisGun, 56) });

  const bbHarita = {};
  for (const r of (bb.satirlar || [])) bbHarita[r.barkod] = r;

  const satirlar = [];
  for (const u of (st.satirlar || [])) {
    const b = bbHarita[u.barkod] || {};
    const sat = sh.sayac[u.barkod] || { adet: 0, ciro: 0, sonSatis: null };
    const gunlukHiz = sat.adet / Math.max(1, sh.gun);
    const tukenmeGun = gunlukHiz > 0 ? Math.round(u.stok / gunlukHiz) : null;

    /* GRUP */
    let grup;
    if (!u.satista && u.stok === 0) grup = "A - Katalogda kayıtlı, stok 0";
    else if (u.stok === 0) grup = "A - Katalogda kayıtlı, stok 0";
    else if (u.stok > 0 && u.stok <= 2) grup = "D - Kritik stok";
    else if (u.stok >= 20 && sat.adet === 0) grup = "E - Yüksek stok, 90 günde satış yok";
    else grup = "C - Stokta ve satışta";

    /* ÖNCELİK — yalnızca ELDEKİ veriden. Gerekçe her zaman yazılır. */
    let oncelik = 4, gerekce = [];
    if (u.stok === 0 && sat.adet > 0) {
      oncelik = 1;
      gerekce.push(`${sh.gun} günde ${sat.adet} adet satılmış ama stok 0`);
    } else if (u.stok > 0 && u.stok <= 2 && sat.adet > 0) {
      oncelik = 1;
      gerekce.push(`stok ${u.stok}, ${sh.gun} günde ${sat.adet} satış` +
        (tukenmeGun !== null ? `, tahmini tükenme ${tukenmeGun} gün` : ""));
    } else if (u.stok === 0 && !u.fiyat) {
      oncelik = 3;
      gerekce.push("stok 0 ve FİYAT TANIMSIZ — stok girilse de satışa çıkmaz");
    } else if (u.stok === 0) {
      oncelik = 3;
      gerekce.push(`stok 0, ${sh.gun} günde satış kaydı yok`);
    } else if (u.stok >= 20 && sat.adet === 0) {
      oncelik = 5;
      gerekce.push(`stok ${u.stok}, ${sh.gun} günde hiç satmamış — yeni alım önerilmez`);
    } else if (sat.adet > 0) {
      oncelik = 2;
      gerekce.push(`stok ${u.stok}, ${sh.gun} günde ${sat.adet} satış`);
    } else {
      gerekce.push(`stok ${u.stok}, ${sh.gun} günde satış kaydı yok`);
    }
    if (b.sira && b.sira > 1 && b.farkYuzde) {
      gerekce.push(`buybox ${b.sira}. sırada, fiyatımız %${b.farkYuzde} yukarıda`);
    }

    satirlar.push({
      grup, oncelik: ONCELIK[oncelik], oncelikNo: oncelik,
      marka: u.marka, kategori: u.kategori, model: u.model,
      stokKodu: u.stokKodu, barkod: u.barkod, ad: u.ad,
      stok: u.stok, satista: u.satista, fiyat: u.fiyat || null,
      buyboxFiyat: b.buybox ?? null, buyboxSira: b.sira ?? null,
      buyboxFark: b.fark ?? null, buyboxFarkYuzde: b.farkYuzde ?? null,
      cokSatici: b.cokSatici ?? null,
      satisAdet: sat.adet, satisCiro: Math.round(sat.ciro * 100) / 100,
      gunlukHiz: Math.round(gunlukHiz * 1000) / 1000,
      tahminiTukenmeGun: tukenmeGun,
      komisyon: u.komisyon ?? null,
      brutKatki: u.fiyat && u.komisyon != null
        ? Math.round(u.fiyat * (1 - u.komisyon / 100) * 100) / 100 : null,
      alisMaliyeti: null, kargoGideri: null, netKar: null,
      yorumSayisi: null, favoriSayisi: null, puan: null,
      hepsiburadaFiyat: null, akakceFiyat: null,
      onerilenSiparisAdedi: null,          /* yönetici doldurur */
      gerekce: gerekce.join(" · "),
      kaynak: "Trendyol API (stok, fiyat, buybox, sipariş)",
    });
  }

  satirlar.sort((a, b) => a.oncelikNo - b.oncelikNo ||
    (b.satisAdet - a.satisAdet) || String(a.ad).localeCompare(String(b.ad), "tr"));

  /* Hepsiburada satirini OLCULEN yoklamadan turet; "canli erisim yok" diye
     sabit metin YAZMA. Baglanti calisiyor olabilir ama fiyat bu tabloya hala
     baglanmamis olabilir: ikisi AYRI seydir ve ayri ayri soylenir. */
  const hbD = await kvOku(env, "durum", {});
  const hbCalisiyor = hbD.hbCanliDurum === "ok" && hbD.hbCanliDogrulananServis > 0;
  const hbSatiri = hbCalisiyor
    ? "hepsiburadaFiyat: Hepsiburada CANLI baglantisi CALISIYOR (son olcum "
      + (hbD.hbCanliSonKontrol || "?") + ", HTTP " + (hbD.hbCanliHttp ?? "?")
      + ", " + (hbD.hbCanliIlan ?? "?") + " ilan), ancak HB fiyati bu tabloya "
      + "HENUZ BAGLANMADI — eslestirme barkod/SKU eslesmesi gerektiriyor."
    : "hepsiburadaFiyat: Hepsiburada canli yoklamasi su an basarili DEGIL (durum: "
      + (hbD.hbCanliDurum || "olculmedi") + ") — fiyat okunamiyor.";

  const say = (f) => satirlar.filter(f).length;
  const tamam = !!(st.tamam && bb.tamam && sh.tamam);
  const ozet = {
    toplamSatir: satirlar.length,
    urunSayisi: st.urunSayisi, varyantSayisi: st.varyantSayisi, satista: st.satista,
    grupA: say((x) => x.grup.startsWith("A")),
    grupC: say((x) => x.grup.startsWith("C")),
    grupD: say((x) => x.grup.startsWith("D")),
    grupE: say((x) => x.grup.startsWith("E")),
    acil: say((x) => x.oncelikNo === 1),
    yuksek: say((x) => x.oncelikNo === 2),
    alma: say((x) => x.oncelikNo === 5),
    buyboxBizde: bb.bizde,
    satisGun: sh.gun, satisSiparis: sh.siparisSayisi,
  };

  return {
    guncellenme: new Date().toISOString(),
    tamam,
    kapsam: {
      stok: st.kapsam, stokTamam: st.tamam,
      buybox: bb.kapsam, buyboxTamam: bb.tamam,
      satis: sh.kapsam, satisTamam: sh.tamam,
    },
    uyari: tamam ? null
      : "EN AZ BİR BÖLÜM EKSİK — bu sayılar mağaza toplamı olarak kullanılamaz.",
    eksikNedenleri: [
      "alisMaliyeti: Cube Ajas bağlantısı yok — net kâr HESAPLANAMIYOR",
      "kargoGideri: sipariş bazında kargo bedeli okunamıyor",
      "yorumSayisi / favoriSayisi / puan: Trendyol API'sinde yok, ürün sayfasından okunması gerekir (bilgisayar gerektirir)",
      hbSatiri,
      "akakceFiyat: Akakçe taraması tarayıcı gerektirir (bilgisayara bağlı görev)",
      "B grubu (katalogda hiç olmayan ürünler): marka kataloglarıyla karşılaştırma gerekir (bilgisayara bağlı)",
      "F grubu (yeni çıkan ürünler): marka sitelerinin taranması gerekir (bilgisayara bağlı)",
    ],
    grupTanimlari: {
      A: "Katalogda kayıtlı, stok 0 — sipariş yeter",
      C: "Stokta ve satışta",
      D: "Kritik stok (1-2 adet)",
      E: "Yüksek stok (20+), seçilen dönemde hiç satmamış",
    },
    ozet,
    dilimBoyu,
    dilimSayisi: Math.max(1, Math.ceil(satirlar.length / dilimBoyu)),
    dilim: dilim == null ? null : Number(dilim),
    ...(satirsiz ? { satirlar: [] }
      : dilim == null ? { satirlar }
      : (() => {
          const b0 = Number(dilim) * dilimBoyu;
          const parca = satirlar.slice(b0, b0 + dilimBoyu);
          return { satirlar: parca,
            satirAraligi: parca.length ? `${b0 + 1}-${b0 + parca.length} / ${satirlar.length}` : "boş dilim",
            sonDilim: b0 + dilimBoyu >= satirlar.length };
        })()),
  };
}

/* ---------- MCP (JSON-RPC over HTTP) ---------- */


/* ---------- Panel tabloları: TAM liste, sayfalama Worker içinde ----------
 * Panel 604 ürünün ham JSON'unu taşıyamaz. Bu işlevler sayfaları burada
 * dolaşır ve yalnızca panelin gösterdiği alanları döndürür.
 * ÖRNEKLEM DEĞİL: kapsam alanı kaç kaydın okunduğunu açıkça söyler.
 */

const DURUM_TR = {
  Created: "Yeni", Picking: "Hazırlanıyor", Invoiced: "Faturalandı",
  Shipped: "Kargoda", Delivered: "Teslim edildi", Cancelled: "İptal",
  UnPacked: "Paket bozuldu", AtCollectionPoint: "Toplama noktasında",
  Returned: "İade edildi", UnDelivered: "Teslim edilemedi",
};

function saatTR(ms) {
  if (!ms) return null;
  const d = new Date(Number(ms) + 3 * 3600 * 1000);   // +03:00
  return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
}
/* Tam tarih (gg.aa.yyyy ss:dd) İstanbul saatiyle. Tabloda yalnızca saat
   tutulduğu için bir siparişin HANGİ GÜN verildiği görünmüyordu. */
/* orderDate ZATEN İstanbul duvar saatidir: ek +3 EKLENMEZ.
   18.12.2026'ya kadar gunTR kullanılıyordu ve sipariş saatleri 3 saat İLERİ
   gösteriliyordu (ör. 14:23 verilen sipariş 17:23 görünüyordu). */
export function gunTRDuvar(ms) {
  if (!ms) return null;
  const d = new Date(Number(ms));
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ` +
         `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
export function saatTRDuvar(ms) {
  if (!ms) return null;
  const d = new Date(Number(ms));
  return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
}
function gunTR(ms) {
  if (!ms) return null;
  const d = new Date(Number(ms) + 3 * 3600 * 1000);   // +03:00
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ` +
         `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
const kisalt = (t, n) => (t ? String(t).slice(0, n) : null);

/* CANLI OLARAK ÖLÇÜLDÜ (18.12.2026): Trendyol sipariş servisi geniş tarih
 * aralıklarını SESSİZCE KIRPIYOR. 90 günlük istek yalnızca aralığın en eski
 * ~2 haftasını döndürdü, hiçbir uyarı vermedi; 14 günlük istek doğru çalıştı.
 * Bu yüzden geniş aralık 14 günlük dilimlere bölünüp birleştirilir. Bölmeden
 * yapılan bir satış hızı hesabı tamamen yanlış olur. */
const PENCERE_MS = 14 * 24 * 3600 * 1000;

function tarihDilimleri(baslangic, bitis) {
  if (!baslangic || !bitis || bitis <= baslangic) return [[baslangic, bitis]];
  const parcalar = [];
  let b = Number(baslangic);
  const son = Number(bitis);
  while (b < son) {
    const u = Math.min(b + PENCERE_MS - 1, son);
    parcalar.push([b, u]);
    b = u + 1;
  }
  return parcalar;
}

/* Çok kalemli siparişte her kalemin komisyon oranı farklı olabilir. Sipariş
 * tutarı kalemlere (amount × quantity) payıyla bölünür, her pay kendi oranıyla
 * çarpılır. Tek kalemde ve oranlar aynıyken sonuç eski hesapla birebir aynıdır.
 * `oran` farklı oranlarda ETKİN (ağırlıklı) orandır. */
function kalemKomisyonu(lines, tutar) {
  const L = lines || [];
  const oranlar = L.map((x) => Number(x.commission) || 0);
  const ilk = oranlar[0] || 0;
  const eksik = L.length > 1 && L.some((x) => x.commission == null);
  const sade = { oran: ilk, tutar: Math.round(tutar * ilk) / 100, eksik };
  if (oranlar.every((r) => r === ilk)) return sade;
  const agirlik = L.map((x) => (Number(x.amount) || 0) * (Number(x.quantity) || 0));
  const toplam = agirlik.reduce((a, b) => a + b, 0);
  /* Pay hesaplanamıyorsa (kalem tutarı yok) komisyon tahmin edilmez. */
  if (!(toplam > 0) || agirlik.some((a) => !(a > 0))) return { ...sade, eksik: true };
  const etkin = agirlik.reduce((a, w, i) => a + w * oranlar[i], 0) / toplam;
  return {
    oran: Math.round(etkin * 100) / 100,
    tutar: Math.round(tutar * etkin) / 100,
    yontem: "kalem-agirlikli",
    eksik,
  };
}

async function tabloSiparisler(env, { baslangic, bitis } = {}) {
  const satirlar = [];
  const gorulen = new Set();
  let toplam = 0, eksik = null;
  const dilimler = (baslangic && bitis) ? tarihDilimleri(baslangic, bitis) : [[baslangic, bitis]];
  /* Alt istek sınırını aşmamak için en fazla 8 dilim (112 gün). */
  const kullanilan = dilimler.slice(0, 8);
  const atlanan = dilimler.length - kullanilan.length;

  for (const [db, dbit] of kullanilan) {
    let sayfa = 0, sayfaSayisi = 1;
    while (sayfa < sayfaSayisi && sayfa < 5) {
      const p = new URLSearchParams({ size: "200", page: String(sayfa) });
      if (db) p.set("startDate", String(db));
      if (dbit) p.set("endDate", String(dbit));
      const r = await tyGet(env, `${TY_BASE}/order/sellers/${S(env)}/orders?${p}`);
      if (r.durum !== 200) {
        eksik = `sipariş dilimi ${new Date(db).toISOString().slice(0,10)} sayfa ${sayfa} HTTP ${r.durum}${r.hata ? " / " + r.hata : ""}`;
        break;
      }
      toplam += r.veri?.totalElements || 0;
      sayfaSayisi = r.veri?.totalPages || 1;
      for (const o of (r.veri?.content || [])) {
        /* Dilim sınırlarında aynı sipariş iki kez dönebilir. */
        if (gorulen.has(o.orderNumber)) continue;
        gorulen.add(o.orderNumber);
      const l = (o.lines || [])[0] || {};
      const tutar = Number(o.totalPrice) || 0;
      const { oran: kom, tutar: komTut, yontem, eksik: komEksik } = kalemKomisyonu(o.lines, tutar);
      satirlar.push({
        no: o.orderNumber, saat: saatTRDuvar(o.orderDate),
        /* TAM TARİH: pencere lastModifiedDate'e göre süzüldüğü için bir
           siparişin hangi gün VERİLDİĞİ ayrıca görünmeli. */
        siparisTarihi: gunTRDuvar(o.orderDate),
        siparisGunu: siparisIstanbulGunu(o),
        paketNo: o.id ?? o.shipmentPackageId ?? null,
        sonDegisim: gunTR(o.lastModifiedDate),
        siparisDamga: Number(o.orderDate) || null,
        urun: kisalt(l.productName, 70),
        adet: (o.lines || []).reduce((a, x) => a + (Number(x.quantity) || 0), 0),
        tutar, brut: Number(o.grossAmount) || 0,
        durum: o.status, durumTr: DURUM_TR[o.status] || o.status,
        kargo: o.cargoProviderName || null,
        fatura: !!(o.invoiceLink || o.invoiceNumber),
        komisyon: kom, komisyonTutar: komTut,
        ...(yontem ? { komisyonYontemi: yontem } : {}),
        ...(komEksik ? { komisyonEksik: true } : {}),
        brutKatki: Math.round((tutar - komTut) * 100) / 100,
        /* Satış hızı barkod bazında hesaplanır: her satırın barkodu ve adedi. */
        barkodlar: (o.lines || []).map((x) => ({
          barkod: x.barcode, adet: Number(x.quantity) || 0,
          tutar: Number(x.amount) || 0,
        })).filter((x) => x.barkod),
      });
      }
      sayfa++;
    }
    if (eksik) break;
  }
  const gunSayisi = (baslangic && bitis) ? Math.round((bitis - baslangic) / 86400000) : null;
  if (!eksik && atlanan > 0) eksik = `aralık çok geniş: ${kullanilan.length} dilim okundu, ${atlanan} dilim atlandı`;
  return {
    guncellenme: new Date().toISOString(),
    kapsam: eksik
      ? `EKSİK TARAMA — ${satirlar.length} sipariş okundu. Sebep: ${eksik}. Bu sayılar TOPLAM DEĞİLDİR.`
      : `${satirlar.length} benzersiz sipariş` + (gunSayisi ? `, ${gunSayisi} gün` : "") +
        `, ${kullanilan.length} adet 14 günlük dilimde okundu. ` +
        `UYARI: Trendyol süzgeci lastModifiedDate'e göre çalışır; listede eski tarihli ama bu aralıkta ` +
        `durumu değişen siparişler de bulunur. Gün ayrımı için siparisTarihi alanına bak.`,
    tamam: !eksik,
    dilimSayisi: kullanilan.length,
    dilimGun: 14,
    toplam, eksik,
    /* Pencerede OLUŞAN ile GÜNCELLENEN ayrımı: panel ikisini karıştırmasın. */
    ...(baslangic ? (() => {
      const olusan = satirlar.filter((x) => x.siparisDamga && x.siparisDamga >= baslangic);
      const ciro = olusan.reduce((a, x) => a + (x.brut || 0), 0);
      return {
        penceredeOlusan: olusan.length,
        penceredeGuncellenen: satirlar.length - olusan.length,
        /* TUTARLILIK (18.12.2026): penceredeOlusan, ÇAĞIRANIN verdiği baslangic
           sınırına göredir. orderDate ise İstanbul duvar saatidir. Çağıran gerçek
           UTC sınırı verirse önceki günün 21:00-24:00 siparişleri "bugün" sayılır.
           Worker'ın kendi bugun özeti duvarGunBasi() kullanır. İki yol farklı
           cevap vermesin diye duvar saatine göre sayı da AYRICA verilir. */
        duvarGunuOlusan: (() => {
          const db = duvarGunBasi();
          return satirlar.filter((x) => x.siparisDamga && x.siparisDamga >= db).length;
        })(),
        duvarGunuNotu:
          "duvarGunuOlusan = İstanbul duvar saatiyle BUGÜN verilmiş sipariş satırı " +
          "sayısı; Worker'ın bugun.paketAdedi ile AYNI tanım. penceredeOlusan ise " +
          "çağıranın baslangic sınırına göredir. İkisi farklıysa sınır farkındandır, " +
          "veri hatası değildir; günlük rapor için duvarGunuOlusan kullanılmalıdır.",
        olusanBrutCiro: Math.round(ciro * 100) / 100,
        olusanSiparisTutari: Math.round(olusan.reduce((a, x) => a + (x.tutar || 0), 0) * 100) / 100,
        tutarNotu: "Bu tutarlar BRÜT CİRO ve SİPARİŞ TUTARI TOPLAMIDIR. Net kâr DEĞİLDİR: alış maliyeti, kargo, reklam ve diğer giderler dahil değildir.",
      };
    })() : {}),
    satirlar,
  };
}

/* V1 ile V2'nin alan yerleri farklı:
 *   V1: u.barcode, u.quantity, u.salePrice, u.onSale, u.brand (metin)
 *   V2: u.variants[0].barcode, .stock.quantity, .price.salePrice, .onSale,
 *       u.brand.name (nesne)
 * Bu eşleyici ikisini de doğru okur; yanlış sürümle boş tablo üretilmez.
 */
/* V2'de bir ürünün BİRDEN FAZLA varyantı olur (renk, beden, kapasite) ve
 * stok, fiyat, barkod, komisyon, satışta bilgisi HER VARYANTTA ayrıdır.
 * Yalnızca variants[0]'a bakmak diğer varyantların stoğunu görünmez yapar.
 * Bu yüzden eşleyici ürün başına BİR DEĞİL, varyant başına BİR satır döner.
 * V1 yanıtında varyant kavramı yok: orada ürünün kendisi tek satırdır. */
function urunSatirlari(u) {
  const marka = u.brand && typeof u.brand === "object" ? u.brand.name : u.brand;
  const gorsel = Array.isArray(u.images) && u.images.length ? u.images[0].url : null;
  const ortak = {
    model: u.productMainId || null, ad: kisalt(u.title, 70),
    marka: marka || null, kategori: u.category?.name || u.categoryName || null, gorsel,
  };
  const vs = Array.isArray(u.variants) ? u.variants : [];
  if (vs.length) {
    return vs.map((v) => ({
      ...ortak,
      model: u.productMainId || v.stockCode || null,
      barkod: v.barcode, stokKodu: v.stockCode || null,
      stok: Number(v.stock?.quantity) || 0,
      fiyat: Number(v.price?.salePrice) || 0,
      satista: !!v.onSale, komisyon: Number(v.commission) || null,
      kilitli: !!v.locked, arsiv: !!v.archived, surum: "v2",
    }));
  }
  return [{
    ...ortak,
    model: u.productMainId || u.stockCode || null,
    barkod: u.barcode, stokKodu: u.stockCode || null,
    stok: Number(u.quantity) || 0,
    fiyat: Number(u.salePrice) || 0,
    satista: !!u.onSale, komisyon: null,
    kilitli: !!u.locked, arsiv: !!u.archived, surum: "v1",
  }];
}

/* Kritik stok tek yerde tanımlanır: panel de bildirim de BUNU kullanır. */
const KRITIK_STOK = (x) => x.satista && x.stok > 0 && x.stok <= 2;

/* Geriye dönük uyumluluk: tek satır isteyen eski çağrılar için. */
function urunSatiri(u) {
  const l = urunSatirlari(u);
  return l.length ? l[0] : {
    model: null, barkod: null, ad: kisalt(u.title, 70), stok: 0,
    fiyat: 0, satista: false, marka: null, komisyon: null,
    kilitli: false, arsiv: false, kategori: null, gorsel: null,
  };
}

/* SÜRÜM KİLİDİ: ilk sayfa hangi sürümden geldiyse taramanın tamamı o sürümden
 * okunur. Yarıda sürüm değişirse V1 ve V2 satırları karışır, sayılar anlamsız
 * olur; onun yerine tarama EKSİK işaretlenip durur. Eksik tarama ASLA toplam
 * sonuç gibi sunulmaz: tamam alanı false kalır ve kapsam bunu yazar. */
async function tabloStok(env, { dilim = null, dilimBoyu = 150, satirsiz = false, ara = null } = {}) {
  const satirlar = [];
  let sayfa = 0, toplam = 0, sayfaSayisi = 1, eksik = null;
  let kilit = null, urunSayisi = 0;
  while (sayfa < sayfaSayisi && sayfa < 14) {
    const r = await urunler(env, { sayfa, adet: 100, surum: kilit || undefined });
    if (r.durum !== 200) {
      eksik = `ürün sayfa ${sayfa} HTTP ${r.durum}${r.hata ? " / " + r.hata : ""}`;
      break;
    }
    if (kilit && r.surum !== kilit) {
      eksik = `sayfa ${sayfa} ${r.surum} sürümünden geldi, tarama ${kilit} ile başlamıştı — karışmaması için durduruldu`;
      break;
    }
    kilit = kilit || r.surum || null;
    toplam = r.veri?.totalElements || 0;
    sayfaSayisi = r.veri?.totalPages || 1;
    for (const u of (r.veri?.content || [])) {
      urunSayisi++;
      for (const s of urunSatirlari(u)) satirlar.push(s);
    }
    sayfa++;
  }
  if (!eksik && sayfaSayisi > 14) eksik = `${sayfaSayisi} sayfanın yalnızca 14'ü okundu (tur başına sayfa sınırı)`;
  const satista = satirlar.filter((x) => x.satista);
  const tamam = !eksik && urunSayisi >= toplam && toplam > 0;
  /* Arama terimi: Turkce buyuk/kucuk harf farkini, bosluk ve tireyi yok sayar;
     model kodlari bosluklu da bosluksuz da yazilabildigi icin (CMXD 9120 /
     CMXD9120) iki bicim de eslesir. */
  const sadeles = (x) => String(x == null ? "" : x)
    .toLocaleLowerCase("tr").replace(/[\s\-_.]/g, "");
  const aranan = ara
    ? satirlar.filter((x) => (
        sadeles(x.ad) + "|" + sadeles(x.barkod) + "|" + sadeles(x.stokKodu)
        + "|" + sadeles(x.model) + "|" + sadeles(x.marka)
      ).includes(sadeles(ara)))
    : null;

  return {
    guncellenme: new Date().toISOString(),
    kapsam: eksik
      ? `EKSİK TARAMA — ${urunSayisi}/${toplam} ürün okundu. Sebep: ${eksik}. Bu sayılar TOPLAM DEĞİLDİR.`
      : (kilit === "v2"
          ? `${urunSayisi}/${toplam} ONAYLI ürün, ${satirlar.length} varyant — V2 yalnızca onaylı ürünleri döner, onay bekleyenler bu sayıda yok`
          : `${urunSayisi}/${toplam} ürün, ${satirlar.length} satır — V1 (YEDEK SERVİS, kullanımdan kaldırıldı)`),
    tamam,
    surum: kilit,
    toplam,
    urunSayisi,
    varyantSayisi: satirlar.length,
    satista: satista.length,
    /* KRİTİK STOK — İKİ AYRI SAYI, TANIMLARIYLA.
       18.12.2026 kalite denetimi haklı olarak çelişki yakaladı: özet "13"
       derken aynı belgenin notu "17" diyordu. İKİSİ DE DOĞRUYDU, farklı
       şeyi ölçüyorlardı. Artık ikisi de adıyla ve tanımıyla veriliyor. */
    kritik: satirlar.filter(KRITIK_STOK).length,
    kritikTanim: "SATIŞTAKİ ve stoğu 1-2 olan varyant sayısı",
    kritikTumVaryant: satirlar.filter((x) => x.stok > 0 && x.stok <= 2).length,
    kritikTumVaryantTanim: "stoğu 1-2 olan TÜM varyantlar (satışa kapalılar DAHİL)",
    kritikFarkNotu: "İki sayı farklıysa aradaki fark SATIŞA KAPALI ve stoğu 1-2 olan varyantlardır.",
    stoksuz: satista.filter((x) => x.stok === 0).length,
    stoksuzTanim: "SATIŞTAKİ ve stoğu 0 olan varyant sayısı",
    stoksuzTumVaryant: satirlar.filter((x) => x.stok === 0).length,
    stoksuzTumVaryantTanim: "stoğu 0 olan TÜM varyantlar (satışa kapalılar DAHİL)",
    kritikGuvenilir: tamam,
    eksik,
    /* DİLİMLEME: 602 varyantın tamamı tek yanıta sığmıyordu (180.000 karakter
     * sınırı satır listesini kesiyordu). Özet sayılar HER ZAMAN tüm satırlar
     * üzerinden hesaplanır; yalnızca döndürülen satır listesi dilimlenir.
     * Panel dilim dilim çağırarak 602 satırın tamamına ulaşır. */
    /* ARAMA: 602 varyant icinde ad, barkod, model veya stok kodu ile suzme.
       Ozet sayilar YUKARIDA tum satirlardan hesaplandi ve DEGISMEZ; arama
       yalnizca donen satir listesini daraltir. Boylece bir kampanya urununun
       magazada olup olmadigi tek cagri ile dogrulanir, 6 dilim okumadan. */
    /* 21.12.2026 HATA: bu blok once geliyordu ve asagidaki satirlar anahtarini
       ayni nesnede TEKRAR tanimlayan dilimleme blogu onu EZIYORDU (JSON'da son
       anahtar kazanir): arama 4 kayit buldu, yanit 602 kaydin tamamini dondu.
       Cozum: arama varsa dondurulecek satirlarin KAYNAGI aranan olur, ve
       satirlar anahtari tek bir yerde yazilir. */
    ...(aranan ? {
      arama: String(ara),
      aramaBulunan: aranan.length,
      aramaNotu: aranan.length
        ? "Bu satirlar ARAMA sonucudur; yukaridaki ozet sayilar MAGAZANIN TAMAMINA aittir."
        : "Arama bu terimle hicbir varyant bulamadi. Urun magazada OLMAYABILIR ya da adi baska yazilmis olabilir.",
    } : {}),
    dilimBoyu,
    dilimSayisi: Math.max(1, Math.ceil(satirlar.length / dilimBoyu)),
    dilim: dilim == null ? null : Number(dilim),
    ...(satirsiz
      ? { satirlar: [], satirNotu: `Satırlar istenmedi. ${(aranan || satirlar).length} varyant için dilim parametresini kullan.` }
      : dilim == null
        ? { satirlar: (aranan || satirlar).slice(0, aranan ? 60 : undefined),
            ...(aranan && aranan.length > 60 ? { aramaKirpildi: true } : {}) }
        : (() => {
            const kaynak = aranan || satirlar;
            const b = Number(dilim) * dilimBoyu;
            const parca = kaynak.slice(b, b + dilimBoyu);
            return {
              satirlar: parca,
              satirAraligi: parca.length ? `${b + 1}-${b + parca.length} / ${kaynak.length}` : `boş dilim (${kaynak.length} satır var)`,
              sonDilim: b + dilimBoyu >= kaynak.length,
            };
          })()),
  };
}

async function tabloBuybox(env, { enFazla = 400, hazirStok = null } = {}) {
  /* Alt istek sınırı (çağrı başına 50): analiz aracı stok tablosunu zaten
     okuduğu için onu tekrar çekmek yerine hazır olanı kullanır. */
  const st = hazirStok || await tabloStok(env);
  if (st.eksik && !st.satirlar.length)
    return { guncellenme: new Date().toISOString(), eksik: st.eksik, satirlar: [] };
  const aktif = st.satirlar.filter((x) => x.satista && x.barkod);
  const hedef = aktif.slice(0, enFazla);
  const fiyatlar = {}; hedef.forEach((x) => { fiyatlar[x.barkod] = x; });
  const satirlar = []; let hataliGrup = 0;
  /* Alt istek sınırı: her grup 1 istek. 25 grup + 4 ürün sayfası güvenli aralıkta. */
  for (let i = 0; i < hedef.length; i += 10) {
    const grup = hedef.slice(i, i + 10).map((x) => x.barkod);
    const r = await tyIstek(env, `${TY_GW}/product/sellers/${S(env)}/products/buybox-information`,
      { yontem: "POST", govde: { barcodes: grup } });
    if (r.durum !== 200) { hataliGrup++; continue; }
    for (const b of (r.veri?.buyboxInfo || [])) {
      const u = fiyatlar[b.barcode] || {};
      const bizim = Number(u.fiyat) || null;
      const bb = Number(b.buyboxPrice) || null;
      satirlar.push({
        barkod: b.barcode, ad: u.ad || null, bizim, buybox: bb,
        sira: Number(b.buyboxOrder) || null,
        fark: bizim !== null && bb !== null ? Math.round((bizim - bb) * 100) / 100 : null,
        farkYuzde: bizim !== null && bb ? Math.round((bizim - bb) / bb * 1000) / 10 : null,
        ikinciFiyat: b.secondBuyboxPrice ?? null,
        cokSatici: !!b.hasMultipleSeller,
      });
    }
    if (i + 10 < hedef.length) await new Promise((x) => setTimeout(x, 300));
  }
  return {
    guncellenme: new Date().toISOString(),
    kapsam: `${satirlar.length} / ${aktif.length} satıştaki ürün okundu`
          + (hataliGrup ? ` — ${hataliGrup} grup HATA verdi` : "")
          + (aktif.length > enFazla ? ` (ilk ${enFazla} ile sınırlandı)` : ""),
    tamam: hataliGrup === 0 && satirlar.length >= Math.min(aktif.length, enFazla),
    aktifUrun: aktif.length, okunan: satirlar.length, hataliGrup,
    bizde: satirlar.filter((x) => x.sira === 1).length,
    satirlar,
  };
}

const ARACLAR = [
  { name: "trendyol_siparisler", description: "Trendyol siparişlerini okur. durum: Created, Picking, Invoiced, Shipped, Delivered, Cancelled. baslangic/bitis: epoch ms.",
    inputSchema: { type: "object", properties: { durum: { type: "string" }, baslangic: { type: "number" }, bitis: { type: "number" }, adet: { type: "number" } } } },
  { name: "trendyol_iadeler", description: "Trendyol iade/talep kayıtlarını sebepleriyle okur.",
    inputSchema: { type: "object", properties: { adet: { type: "number" } } } },
  { name: "trendyol_urunler", description: "Urun listesini sayfa sayfa okur (stok, fiyat, durum). Once Product V2 onayli servisini dener, olmazsa V1e duser. surum: v1 veya v2 ile zorlanabilir.",
    inputSchema: { type: "object", properties: { sayfa: { type: "number" }, adet: { type: "number" }, surum: { type: "string" } } } },
  { name: "trendyol_sorular", description: "Cevaplanmamış müşteri/ürün sorularını okur.",
    inputSchema: { type: "object", properties: { adet: { type: "number" } } } },
  { name: "buybox_firsatlari", description: "PROAKTIF BUYBOX FIRSATLARI: buybox'u kaybettigimiz ama kazanmaya YAKIN oldugumuz urunler, fiyat farki ve sirasiyla. Siniflar: cok-yakin (%0-1), yakin (%1-3), ulasilabilir (%3-5). Bunlar OLCULEN farklardir; FIYAT ONERISI DEGILDIR ve hicbir fiyat degistirilmez. Alis maliyeti bilinmeden karlilik hesaplanamaz.",
    inputSchema: { type: "object", properties: {
      pazar: { type: "string", description: "trendyol veya hepsiburada" },
      sinif: { type: "string", description: "cok-yakin, yakin, ulasilabilir" },
      enFazla: { type: "number" },
    } } },
  { name: "trendyol_buybox", description: "Verilen barkodlar için buybox bilgisini okur (10'arlı gruplar).",
    inputSchema: { type: "object", properties: { barkodlar: { type: "array", items: { type: "string" } } }, required: ["barkodlar"] } },
  { name: "buybox_fiyat_hesabi", description: "Buybox farkini ve sadece maliyet, komisyon, kargo VERILDIYSE varsayimsal katki senaryosunu hesaplar. Fiyat onerisi, net kar ve fiyat degisikligi YOK.",
    inputSchema: { type: "object", properties: { bizimFiyat: { type: "number" }, buyboxFiyat: { type: "number" }, komisyonOrani: { type: "number" }, alisMaliyeti: { type: "number" }, kargoMaliyeti: { type: "number" } }, required: ["bizimFiyat","buyboxFiyat","komisyonOrani"] } },
  { name: "tablo_siparisler", description: "Panel icin TAM siparis tablosu. DIKKAT: Trendyol suzgeci lastModifiedDate'e gore calisir, bu yuzden eski tarihli ama bugun durumu degisen siparisler de doner. Gun ayrimi icin satirdaki siparisTarihi alanina ve ozetteki penceredeOlusan/penceredeGuncellenen sayilarina bak. Tutarlar brut cirodur, net kar DEGILDIR.",
    inputSchema: { type: "object", properties: { baslangic: { type: "number" }, bitis: { type: "number" } } } },
  { name: "crm_firsat_yaz", description: "Musteri Kazanimi ve Is Gelistirme Merkezi: kurumsal satis firsati, insaat projesi, personel avantaj adayi veya isbirligi adayi kaydeder. KAYNAK ve sonDogrulama ZORUNLUDUR. Kisisel cep telefonu (05xx) ve kisisel e-posta iceren kayitlar REDDEDILIR. Tamamlanmis projeler otomatik olarak aktif-degil isaretlenir. Ayni firma+proje yeniden YENI firsat sayilmaz. Teklif gondermez, mesaj atmaz, indirim tanimlamaz.",
    inputSchema: { type: "object", properties: {
      kayit: { type: "object", description: "tur (insaat-projesi, kurumsal-satis, personel-avantaj, isbirligi, ceyiz, magaza-randevusu), firmaAdi, kaynak ve sonDogrulama zorunlu. Digerleri: faaliyetAlani, webSitesi, kurumsalAdres, kurumsalTelefon, kurumsalEposta, satinAlmaIletisim, projeAdi, daireSayisi, asama, teslimTarihi, urunIhtiyaci, gerekce, oncelik, bolge, magaza, calisanSayisi, istanbulLokasyonlari, mevcutAvantajProgrami, onerilenKampanya, isbirligiPotansiyeli, iletisimIzni, notlar." },
      kimKaydetti: { type: "string" },
    }, required: ["kayit"] } },
  { name: "crm_firsat_oku", description: "Kayitli satis firsatlarini okur. tur ve firsatDurumu (aktif, dogrulama-bekliyor, aktif-degil, iletisim-kapali) ile suzulur. Bunlar ARASTIRILMIS firsatlardir, alinmis siparis DEGILDIR.",
    inputSchema: { type: "object", properties: {
      tur: { type: "string" }, firsatDurumu: { type: "string" }, enFazla: { type: "number" },
    } } },
  { name: "crm_firsat_ret", description: "Ticari iletisim istemeyen firmayi ret listesine alir; o firma BIR DAHA firsat olarak donmez. 6563 sayili Kanun ve IYS geregi.",
    inputSchema: { type: "object", properties: {
      kimlik: { type: "string" }, neden: { type: "string" },
    }, required: ["kimlik"] } },
  { name: "tablo_stok", description: "Panel icin TAM urun/stok tablosu. 598 onayli urunun tamami sayfa sayfa okunur; her VARYANT icin bir satir doner (602 varyant). Ozet sayilar her zaman TUM satirlar uzerinden hesaplanir. Satir listesi tek yanita sigmadigi icin dilim parametresiyle parca parca alinir: dilim=0,1,2... dilimSayisi kadar. satirsiz=true yalnizca ozeti doner. ara parametresine model adi veya barkod verilirse yalnizca eslesen varyantlar doner (bosluk, tire ve buyuk/kucuk harf onemsiz); ozet sayilar yine MAGAZANIN TAMAMINA aittir. tamam=false ise tarama EKSIKTIR, sayilari toplam gibi kullanma.",
    inputSchema: { type: "object", properties: { dilim: { type: "number" }, dilimBoyu: { type: "number" }, satirsiz: { type: "boolean" } } } },
  { name: "tablo_buybox", description: "Panel icin buybox tablosu: satistaki TUM urunler 10'arli gruplarla okunur. kapsam alani kac urun okundugunu soyler.",
    inputSchema: { type: "object", properties: { enFazla: { type: "number" } } } },
  { name: "sepette365_urunler", description: "Sepette365 XML kaynak kataloğundaki ürünleri sayfa sayfa okur (SALT OKUNUR; sayfa en fazla 50). Stok XML kaynak stoğudur, fiziksel mağaza stoğu değildir. Maliyet ve indirim bilgisi yoktur.",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", additionalProperties: false, properties: {
      grup: { type: "string", enum: ["tumu", "ceyizSetleri", "buzdolabi", "camasirMakinesi", "bulasikMakinesi", "kurutmaMakinesi", "kucukEvAletleri", "pisirme", "televizyon", "supurge", "diger"] },
      aktif: { type: "string", enum: ["tumu", "aktif", "pasif"] },
      stok: { type: "string", enum: ["tumu", "stoklu", "stoksuz", "bilinmiyor"] },
      ara: { type: "string", maxLength: 60, description: "ad, model, barkod veya marka" },
      sayfa: { type: "integer", minimum: 1 }, boyut: { type: "integer", minimum: 1, maximum: 50 },
    } } },
  { name: "sistem_durumu", description: "Bağlantı durumu, son başarılı kontrol, hata kayıtları ve bildirim geçmişi.",
    inputSchema: { type: "object", properties: {} } },
  { name: "tablo_analiz", description: "SATIN ALMA ANALIZI: stok (varyant bazinda), buybox ve satis hizi tek tabloda birlestirilir. Urunler A/C/D/E gruplarina ve 1-5 oncelik seviyelerine ayrilir, her kararin gerekcesi yazilir. Elde olmayan veriler (alis maliyeti, kargo, yorum, Akakce, Hepsiburada canli) BOS birakilir ve eksikNedenleri alaninda neden eksik olduklari acikca yazilir. Satir listesi dilim parametresiyle parca parca alinir. satirsiz=true yalnizca ozeti doner.",
    inputSchema: { type: "object", properties: { satisGun: { type: "number" }, dilim: { type: "number" }, dilimBoyu: { type: "number" }, satirsiz: { type: "boolean" } } } },
  { name: "hb_canli_test", description: "Hepsiburada CANLI ortam baglanti testi (SALT OKUNUR). Iki Basic kimlik bicimini sirayla dener ve hangisinin calistigini raporlar. 403 donerse entegrator yetkisi henuz aktif degildir. Hicbir Secret degeri donmez. POST/PUT/PATCH/DELETE YAPILMAZ.",
    inputSchema: { type: "object", properties: {} } },
  { name: "mobil_kuyruk_oku", description: "Mobil uygulamadan gonderilen islem kuyrugunu okur (SALT OKUNUR). Gorev verme, Genel Mudure talimat ve icerik onay/red/duzeltme istekleri. Her kayitta islemId, tur, hedef, baslik, aciklama, oncelik, durum, isteyen (denetim izi) ve zaman bulunur. Ticari islem turu YOKTUR.",
    inputSchema: { type: "object", properties: {} } },
  { name: "mobil_kuyruk_isle", description: "Panele aktarilan islemleri ISLENDI olarak imler. YALNIZCA durum ve islenme alanlarini degistirir; islemin icerigine, isteyenine ve denetim izine DOKUNMAZ. Yalnizca mobil:kuyruk anahtarina yazar. Degisiklik yoksa KV'ye YAZMAZ.",
    inputSchema: { type: "object", properties: { islemIdler: { type: "array", items: { type: "string" } } }, required: ["islemIdler"] } },
  { name: "mobil_ozet_yaz", description: "MOBIL VERI KOPRUSU. 20 personelin calisma kayitlarini, gorev ozetlerini ve islem gecmisini mobil uygulamaya tasir. YALNIZCA tek KV anahtarina (mobil:ozet) yazar; R2'ye, diger KV kayitlarina, fiyat/stok/siparis/ilan/reklam/iade verisine ERISEMEZ. Beyaz liste disi alan iceren yuk REDDEDILIR. Yuk 15 dakikadan eski olamaz, 60 KB'i asamaz, en fazla 25 personel ve 60 gorev tasiyabilir. Ayni icerik 20 dakika icinde yeniden gonderilirse YAZILMAZ (gereksiz KV yazmasi onlenir).",
    inputSchema: { type: "object", properties: { yuk: { type: "object", description: "uretilme (ISO), personel[], gorevler[], gorevSayaci, sayaclar, istege bagli ek{hb,oturum,satis}" } }, required: ["yuk"] } },
  { name: "hb_canli_paketler", description: "Hepsiburada CANLI paket ve kargo durumlari (SALT OKUNUR). durum: paketlenmis (varsayilan, paketlenecek siparisler) | kargoda | teslim | teslimEdilemedi | faturasiz. Kayit sinirlari resmi: paketlenmis 10, digerleri 50. Tarih araligi EN FAZLA 24 SAAT; daha genisi dilimlere bolunmelidir. Musteri kisisel verileri yanittan CIKARILIR. Paketlenecek siparis sayisinin 0 olmasi toplam satisin 0 oldugu anlamina GELMEZ.",
    inputSchema: { type: "object", properties: { durum: { type: "string" }, limit: { type: "number" }, offset: { type: "number" }, baslangic: { type: "string", description: "YYYY-AA-GG SS:dd" }, bitis: { type: "string" } } } },
  { name: "hb_canli_siparis_detay", description: "Hepsiburada CANLI tek siparisin detayi, siparis numarasiyla (SALT OKUNUR). Kalem ve fiyat bilgisi icin kullanilir; /orders listesi bu magazada totalCount 0 donduru icin siparis numarasi paket servislerinden alinir. Musteri kisisel verileri CIKARILIR. Siparis DEGISTIRILMEZ.",
    inputSchema: { type: "object", properties: { siparisNo: { type: "string" } }, required: ["siparisNo"] } },
  { name: "hb_canli_paket_detay", description: "Hepsiburada CANLI tek paketin kargo bilgisi (SALT OKUNUR). paketNo zorunlu. Musteri kisisel verileri CIKARILIR. Kargo islemi YAPILMAZ.",
    inputSchema: { type: "object", properties: { paketNo: { type: "string" } }, required: ["paketNo"] } },
  { name: "hb_canli_buybox", description: "Hepsiburada CANLI buybox siralamasi (SALT OKUNUR). EN FAZLA 10 SKU sorgulanabilir (resmi sinir); fazlasi reddedilir, listeyi 10'luk gruplara bolun. Yalnizca satista (IsSalable) SKU'lar icin anlamlidir. Her satici icin sira, fiyat, kargoya verilis suresi ve magaza puani doner. Fiyat DEGISTIRILMEZ.",
    inputSchema: { type: "object", properties: { skular: { type: "array", items: { type: "string" }, description: "En fazla 10 Hepsiburada SKU" } }, required: ["skular"] } },
  { name: "hb_canli_sorular", description: "Hepsiburada CANLI musteri sorulari, Saticiya Sor (SALT OKUNUR). Parametresiz cagrilirsa cevap BEKLEYEN sorular doner (durum 1). sayilar:true soru sayilarini verir. numara verilirse o sorunun detayi doner. Musteri kisisel verileri yanittan CIKARILIR. Soru YANITLAMA ucu YOKTUR; cevap taslaklari Mehmet Bey'in onayina sunulur, hicbir cevap gonderilmez.",
    inputSchema: { type: "object", properties: { durum: { type: "number", description: "1 = cevap bekleyen" }, sayfa: { type: "number" }, adet: { type: "number" }, sayilar: { type: "boolean" }, numara: { type: "string" } } } },
  { name: "hb_canli_iadeler", description: "Hepsiburada CANLI iade/talep kayitlari (SALT OKUNUR). durum verilirse statuye gore suzer: NewRequest, AwaitingAction, InDispute, Accepted, Rejected, Refunded, Cancelled. Musteri adi, telefonu ve adresi yanittan CIKARILIR. Talebe yanit verme, onaylama veya reddetme ucu YOKTUR; iade karari Mehmet Bey'e aittir.",
    inputSchema: { type: "object", properties: { durum: { type: "string" }, limit: { type: "number" }, offset: { type: "number" } } } },
  { name: "hb_canli_siparisler", description: "Hepsiburada CANLI siparisleri (SALT OKUNUR). Gercek magaza siparisleridir. baslangic ve bitis YYYY-AA-GG bicimindedir. Musteri adi, telefonu ve adresi yanittan CIKARILIR. Hicbir siparis durumu degistirilmez.",
    inputSchema: { type: "object", properties: { baslangic: { type: "string" }, bitis: { type: "string" }, limit: { type: "number" }, offset: { type: "number" } } } },
  { name: "hb_canli_listeler", description: "Hepsiburada CANLI listeleme kayitlari: urun, fiyat ve stok (SALT OKUNUR). Gercek magaza ilanlaridir. Fiyat ve stok DEGISTIRILMEZ.",
    inputSchema: { type: "object", properties: { limit: { type: "number" }, offset: { type: "number" } } } },
  { name: "hb_sit_test", description: "Hepsiburada SIT (TEST ortami) baglanti ve kimlik dogrulama testi. Basic Auth + User-Agent ile siparis, listeleme ve kategori servislerini tek tek dener, HTTP kodlarini raporlar. SALT OKUNUR. Kimlik bilgisi DONDURMEZ. Canli ortam degildir.",
    inputSchema: { type: "object", properties: {} } },
  { name: "hb_sit_siparisler", description: "Hepsiburada SIT TEST siparislerini okur. Gercek magaza siparisi DEGILDIR, test ortami verisidir.",
    inputSchema: { type: "object", properties: { limit: { type: "number" }, offset: { type: "number" } } } },
  { name: "hb_sit_siparis_detay", description: "Hepsiburada SIT TEST siparis detayi. Test ortami verisidir.",
    inputSchema: { type: "object", properties: { siparisNo: { type: "string" } }, required: ["siparisNo"] } },
  { name: "hb_sit_listeler", description: "Hepsiburada SIT TEST listeleme kayitlari (stok ve fiyat). Test ortami verisidir, canli magaza stogu DEGILDIR.",
    inputSchema: { type: "object", properties: { limit: { type: "number" }, offset: { type: "number" } } } },
  { name: "hb_sit_liste_sku", description: "Hepsiburada SIT TEST ortaminda tek bir SKU'nun listeleme kaydi.",
    inputSchema: { type: "object", properties: { sku: { type: "string" } }, required: ["sku"] } },
  { name: "hb_sit_test_siparisi", description: "Hepsiburada SIT STUB ortaminda TEST siparisi olusturur. TEK YAZMA UCU, Mehmet Bey 18.12.2026'da acikca onayladi. onay:true verilmezse HICBIR ISTEK YAPILMAZ, yalnizca ne gonderilecegi doner. Canli magazada hicbir degisiklik yapmaz; stub ucunun canli karsiligi YOKTUR. Govde resmi semaya gore alan alan denetlenir.",
    inputSchema: { type: "object", properties: {
      govde: { type: "object", description: "Resmi semaya uygun test siparisi govdesi. LineItems zorunlu; her kalemde MerchantId ve Sku zorunlu." },
      onay: { type: "boolean", description: "true ise istek gercekten gonderilir. Varsayilan false (kuru calistirma)." }
    }, required: ["govde"] } },
  { name: "hb_sit_kategoriler", description: "Hepsiburada SIT TEST kategori agaci.",
    inputSchema: { type: "object", properties: { sayfa: { type: "number" }, adet: { type: "number" } } } },
  { name: "uretim_bilet", description: "Onaya bagli TEK KULLANIMLIK yukleme bileti uretir. YALNIZCA Mehmet Bey'in onayladigi, yolu ve SHA-256 ozeti birebir tutan bir kayit varsa bilet cikar. 15 dakika gecerlidir, baska dosyaya tasinamaz. MCP_TOKEN tek basina bilet uretemez.",
    inputSchema: { type: "object", properties: {
      onayKaydi: { type: "string", description: "Onay kaydi kimligi, ornegin is-20261219-0001" },
      yol: { type: "string", description: "Hedef yol, ornegin onayli-icerikler/post.png" },
      sha256: { type: "string", description: "Dosyanin SHA-256 ozeti (64 onaltilik karakter)" }
    }, required: ["onayKaydi", "yol", "sha256"] } },
  { name: "uretim_denetim", description: "Uretim yukleme kapisinin GERCEK R2 ortamindaki oto-denetimi: kucuk test dosyasi yukleme, atomik uzerine yazma engeli, geri okuma ve butunluk, silme ucunun yoklugu, jeton denetimleri. Sunucu tarafinda calisir; hicbir jeton yanitta yer almaz. Mevcut altunbas-medya arsivine DOKUNMAZ.",
    inputSchema: { type: "object", properties: {} } },
  { name: "medya_ozet", description: "ALTUNBAS medya kutuphanesi ozeti (Cloudflare R2, kova altunbas-medya). On ek basina nesne sayisi, toplam boyut ve ucretsiz katman kullanimi. SALT OKUNUR.",
    inputSchema: { type: "object", properties: {} } },
  { name: "medya_liste", description: "Medya kutuphanesindeki nesneleri sayfa sayfa listeler. onek ile daralt (urun-fotograflari/, kurumsal/logolar/, raporlar/ ...). devam true ise imlec ile sonraki sayfaya gec. SALT OKUNUR.",
    inputSchema: { type: "object", properties: { onek: { type: "string" }, adet: { type: "number" }, imlec: { type: "string" } } } },
  { name: "medya_indir", description: "Kurumsal marka varligini (logo, tasarim referansi) PARCA PARCA indirir; govde base64 doner. Arac cikti tavani nedeniyle tek cagrida en fazla 64 KiB ham veri gelir: sonrakiBaslangic null olana dek cagriyi o degerle tekrarlayin, parcalari birlestirin ve sha256 ile dogrulayin. SALT OKUNUR. YALNIZCA kurumsal/logolar/ ve kurumsal/tasarim-referanslari/ oneklerine aciktir; urun fotograflari bu uctan INDIRILEMEZ. Yol, boyut, gercek dosya turu ve SHA-256 denetimi uygulanir.",
    inputSchema: { type: "object", properties: {
      anahtar: { type: "string", description: "Nesne anahtari, ornegin kurumsal/logolar/altunbas.png" },
      baslangic: { type: "number", description: "Parcanin baslangic bayti. Ilk cagri icin 0 veya bos birakin." },
      uzunluk: { type: "number", description: "Istenen bayt sayisi. En fazla 65536; bos birakilirsa 65536." }
    }, required: ["anahtar"] } },
  { name: "medya_bilgi", description: "Tek bir medya nesnesinin ust bilgisi: boyut, yuklenme zamani, etag, tip. Govde indirmez. SALT OKUNUR.",
    inputSchema: { type: "object", properties: { anahtar: { type: "string" } }, required: ["anahtar"] } },

];


async function aracCalistir(env, ad, args = {}) {
  switch (ad) {
    case "trendyol_siparisler": return tyMcpYaniti(siparisler(env, args));
    case "trendyol_iadeler": return tyMcpYaniti(iadeler(env, args));
    case "trendyol_urunler": return urunler(env, args);
    case "trendyol_sorular": return tyMcpYaniti(sorular(env, args));
    case "buybox_firsatlari": return firsatListesi(env, {...args,olcumler:(await kvOku(env,"durum",{})).buyboxOlcumler});
    case "trendyol_buybox": return buybox(env, args);
    case "buybox_fiyat_hesabi": return buyboxDegerlendir(args);
    case "tablo_siparisler": return tabloSiparisler(env, args);
    case "crm_firsat_yaz": return firsatYaz(env, args);
    case "crm_firsat_oku": return firsatOku(env, args);
    case "crm_firsat_ret": return firsatRet(env, args);
    case "tablo_stok": return tabloStok(env, args);
    case "tablo_buybox": return tabloBuybox(env, args);
    case "sistem_durumu": return saglik(env);
    case "sepette365_urunler": return sepette365Urunler(env, args);
    case "tablo_analiz": return tabloAnaliz(env, args);
    case "hb_canli_test": return hbCanliBaglantiTesti(env);
    case "mobil_kuyruk_oku": return kuyrukOku(env);
    case "mobil_kuyruk_isle": return kuyrukIsle(env, args || {});
    case "mobil_ozet_yaz": return mobilOzetYaz(env, args || {});
    case "hb_canli_paketler": return hbCanliPaketler(env, args || {});
    case "hb_canli_siparis_detay": return hbCanliSiparisDetay(env, args || {});
    case "hb_canli_paket_detay": return hbCanliPaketDetay(env, args || {});
    case "hb_canli_buybox": return hbCanliBuybox(env, args || {});
    case "hb_canli_sorular": return hbCanliSorular(env, args || {});
    case "hb_canli_iadeler": return hbCanliIadeler(env, args || {});
    case "hb_canli_siparisler": return hbCanliSiparisler(env, args || {});
    case "hb_canli_listeler": return hbCanliListeler(env, args || {});
    case "hb_sit_test": return hbBaglantiTesti(env);
    case "hb_sit_siparisler": return hbSiparisler(env, args);
    case "hb_sit_siparis_detay": return hbSiparisDetay(env, args);
    case "hb_sit_listeler": return hbListeler(env, args);
    case "hb_sit_liste_sku": return hbListeSku(env, args);
    case "hb_sit_test_siparisi": return hbTestSiparisiOlustur(env, args || {});
    case "hb_sit_kategoriler": return hbKategoriler(env, args);
    case "uretim_bilet": return uretimBiletUret(env, args);
    case "uretim_denetim": return uretimOtoDenetim(env);
    case "medya_ozet": return medyaOzet(env);
    case "medya_liste": return medyaListe(env, args);
    case "medya_indir": return medyaIndir(env, args.anahtar, args.baslangic, args.uzunluk);
    case "medya_bilgi": return medyaBilgi(env, args.anahtar);
    default: return { hata: `bilinmeyen araç: ${ad}` };
  }
}

async function mcpIstek(request, env) {
  const g = await request.json();
  const cevap = (result) => json({ jsonrpc: "2.0", id: g.id, result });
  if (g.method === "initialize") {
    return cevap({
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "altunbas-pazaryeri", version: "1.0.0" },
    });
  }
  if (g.method === "tools/list") return cevap({ tools: ARACLAR });
  if (g.method === "tools/call") {
    const sonuc = await aracCalistir(env, g.params?.name, g.params?.arguments || {});
    return cevap({ content: [{ type: "text", text: JSON.stringify(sonuc).slice(0, 180000) }] });
  }
  if (g.method === "notifications/initialized") return new Response(null, { status: 202 });
  return json({ jsonrpc: "2.0", id: g.id, error: { code: -32601, message: "yok" } });
}

/* ---------- giriş ---------- */

export default {
  async fetch(request, env) {
    const u = new URL(request.url);
    if (u.pathname === "/" && request.method === "GET") {
      return new Response("ALTUNBAS pazaryeri okuma servisi. Yetki gerekir.", { status: 200 });
    }
    /* MOBIL UYGULAMA (PWA) — 18.12.2026
       Bu yol MCP_TOKEN ile DEGIL, Cloudflare Access ile korunur. Bu yuzden
       token kapisindan ONCE ele alinir: mobil istemci hicbir sir tasimaz.
       KAPI KAPALI DOGAR: ACCESS_AUD/ACCESS_TEAM secret'lari tanimli degilse
       veri ucu 503 doner ve HICBIR SIRKET VERISI vermez (51 test ile dogrulandi). */
    // ÜRETİM YÜKLEME KAPISI. MCP kapısından ÖNCE, çünkü kendi iki sırlı
    // kimliğini uygular: MCP_TOKEN *ve* URETIM_TOKEN birlikte gerekir.
    // Yalnızca PUT. Silme veya okuma ucu yoktur.
    if (u.pathname.startsWith("/uretim/")) {
      return uretimIstegi(request, env);
    }

    if (u.pathname === "/uygulama" || u.pathname.startsWith("/uygulama/")) {
      return uygulamaIstegi(request, env, () => kvOku(env, "durum", {}));
    }

    if (!yetkiVar(request, env)) {
      return json({ hata: "yetkisiz" }, 401);
    }
    if (u.pathname === "/durum") return json(await saglik(env));

    /* Medya kütüphanesi — SALT OKUNUR. Yalnızca GET; yazma ve silme ucu YOKTUR.
       Yetki kapısı yukarıda geçildi, yani token olmadan buraya gelinemez. */
    if (u.pathname.startsWith("/medya/")) {
      if (request.method !== "GET") return json({ hata: "yalnizca GET" }, 405);
      try {
        const anahtar = decodeURIComponent(u.pathname.slice("/medya/".length));
        medyaAnahtarDenetle(anahtar);
        const r = await medyaOku(env, anahtar);
        return r || json({ hata: "bulunamadi", anahtar }, 404);
      } catch (e) {
        if (e instanceof MedyaRed) return json({ hata: "reddedildi", sebep: e.message }, 403);
        return json({ hata: "medya okunamadi" }, 500);
      }
    }
    if (u.pathname === "/mcp" && request.method === "POST") {
      try {
        const cevap = await mcpIstek(request, env);
        // Başarılı MCP çağrısını kaydet. Bu olmadan "mcp" kaynaklı bir hata
        // ASLA çözülmüş sayılamıyordu: hatalariAyir() bir hatayı ancak aynı
        // kaynak için DAHA YENİ bir başarı varsa "çözülen"e taşır ve
        // isBasari.mcp hiçbir yerde yazılmıyordu. Bu yüzden 18.12'deki
        // "gun is not defined" kayıtları düzeltilmesine rağmen günlerce
        // "AKTİF hata" olarak göründü.
        await mcpBasariKaydet(env);
        return cevap;
      }
      catch (e) { await hataKaydet(env, "mcp", e.message || e); return json({ hata: String(e) }, 500); }
    }
    return json({ hata: "bulunamadi" }, 404);
  },

  async scheduled(event, env, ctx) {
    yazmaSayaciSifirla();
    ctx.waitUntil(turCalistir(env));
  },
};

/* Yalnızca testler için dışa aktarım. Cloudflare Worker çalışma zamanı
   sadece `default` dışa aktarımını kullanır; bunlar üretimi etkilemez. */
export { kalemKomisyonu, urunSatirlari, urunSatiri, hatalariAyir, KRITIK_STOK, kapiDenetle, yetkiVar, sabitKarsilastir };
