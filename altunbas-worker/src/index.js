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

import { ARALIKLAR, sirasiGelenler, ONEM, bildirimGonderilsinMi, buyboxDegerlendir } from "./zamanlayici.js";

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
    parametreler: { size: "sayi", status: "durumListesi", startDate: "sayi", endDate: "sayi" },
  },
  {
    ad: "iadeler",
    yontem: "GET",
    kalip: /^\/integration\/order\/sellers\/\d+\/claims$/,
    parametreler: { size: "sayi" },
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
async function kvYaz(env, anahtar, deger) {
  if (!env.DURUM) return;
  await env.DURUM.put(anahtar, JSON.stringify(deger));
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
    if (surum === "v2") return { ...r2, surum: "v2" };
  }
  const r1 = await tyGet(env,
    `${TY_BASE}/product/sellers/${S(env)}/products?page=${sayfa}&size=${boyut}`);
  return { ...r1, surum: "v1" };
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

async function saglik(env) {
  const t0 = Date.now();
  const c = await siparisler(env, { adet: 1 });
  const durum = await kvOku(env, "durum", {});
  const hatalar = await kvOku(env, "hatalar", []);
  const bildirimler = await kvOku(env, "bildirimler", []);
  return {
    trendyol: { baglanti: c.durum === 200 ? "ok" : "hata", httpDurum: c.durum, sureMs: Date.now() - t0 },
    hepsiburada: { baglanti: env.HB_USER ? "yapilandirildi" : "yapilandirilmadi" },
    sonBasariliKontrol: durum.sonBasarili || null,
    sonKontrol: durum.sonKontrol || null,
    sonHatalar: hatalar.slice(0, 5),
    sonBildirimler: bildirimler.slice(0, 5),
  };
}

/* ---------- Cron: merkezi zamanlayıcı ---------- */

/* KV yazmayı 1.000/gün sınırında tutmak için: durum sadece DEĞİŞTİĞİNDE,
   "son kontrol" damgası 15 dakikada bir yazılır. */
async function durumYaz(env, eski, yeni, zorla = false) {
  const degisti = JSON.stringify({ ...eski, sonKontrol: 0, sonTur: 0 }) !==
                  JSON.stringify({ ...yeni, sonKontrol: 0, sonTur: 0 });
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

async function isSiparisler(env, d) {
  const gun = new Date(); gun.setUTCHours(0, 0, 0, 0);
  const r = await siparisler(env, { baslangic: gun.getTime(), bitis: Date.now(), adet: 100 });
  if (r.durum !== 200) throw new Error(`siparis HTTP ${r.durum}`);
  const c = r.veri?.content || [];
  let ciro = 0;
  for (const o of c) ciro += Number(o.grossAmount) || 0;
  d.bugunSiparis = c.length;
  d.bugunCiro = Math.round(ciro * 100) / 100;
  if (d.bugunSiparis > (d.oncekiSiparis ?? d.bugunSiparis)) {
    await bildirimEkle(env, ONEM.ONEMLI, `yeni-siparis-${d.bugunSiparis}`,
      `Yeni sipariş geldi. Bugün ${d.bugunSiparis} sipariş / ${d.bugunCiro} TL`);
  }
  d.oncekiSiparis = d.bugunSiparis;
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
  /* 604 ürün tek turda okunmaz (CPU + alt istek sınırı). Her turda bir sayfa. */
  const sayfa = (d.stokSayfa || 0);
  const r = await urunler(env, { sayfa, adet: 100 });
  if (r.durum !== 200) throw new Error(`urun HTTP ${r.durum}${r.hata ? " / " + r.hata : ""}`);
  const c = r.veri?.content || [];
  const az = c.filter((p) => p.onSale && (p.quantity || 0) > 0 && (p.quantity || 0) <= 2).length;
  d.stokAzSayfa = { ...(d.stokAzSayfa || {}), [sayfa]: az };
  d.stokAz = Object.values(d.stokAzSayfa).reduce((a, b) => a + b, 0);
  d.stokSayfa = (sayfa + 1) % Math.max(1, r.veri?.totalPages || 1);
  if (d.stokSayfa === 0 && d.stokAz > 0) {
    await bildirimEkle(env, ONEM.BILGI, `stok-${d.stokAz}`, `Stoğu 1-2 kalan ${d.stokAz} ürün var.`);
  }
}

async function isBuybox(env, d) {
  /* Barkod listesi KV'de tutulur; her turda 30 barkod (3 grup) bakılır. */
  let barkodlar = await kvOku(env, "barkodlar", null);
  if (!barkodlar) {
    const r = await urunler(env, { sayfa: 0, adet: 200 });
    barkodlar = (r.veri?.content || []).filter((p) => p.onSale && p.barcode).map((p) => p.barcode);
    await kvYaz(env, "barkodlar", barkodlar);
  }
  const bas = (d.buyboxIndeks || 0) % Math.max(1, barkodlar.length);
  const dilim = barkodlar.slice(bas, bas + 30);
  if (!dilim.length) { d.buyboxIndeks = 0; return; }
  const r = await buybox(env, { barkodlar: dilim });
  let bizde = 0, yakin = 0;
  for (const g of r.gruplar || []) {
    for (const b of g.veri?.buyboxInfo || []) {
      if (b.buyboxOrder === 1) bizde++;
      else if (b.buyboxOrder === 2) yakin++;
    }
  }
  d.buyboxSonDilim = { bas, adet: dilim.length, bizde, ikinciSirada: yakin };
  d.buyboxIndeks = bas + 30 >= barkodlar.length ? 0 : bas + 30;
  if (yakin > 0) {
    await bildirimEkle(env, ONEM.BILGI, `buybox-2-${bas}-${yakin}`,
      `${yakin} üründe buybox'ta 2. sıradayız. Fiyat farkı incelenmeli (fiyat değiştirilmedi).`);
  }
}

const ISLER = {
  siparisler: isSiparisler, sorular: isSorular, iadeler: isIadeler,
  kargoFatura: isKargoFatura, stok: isStok, buybox: isBuybox,
};

async function turCalistir(env) {
  const simdi = new Date();
  const dakika = Math.floor(simdi.getTime() / 60000);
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
    } catch (e) {
      await hataKaydet(env, is, e.message || e);
      yeni.sonHata = { is, zaman: simdi.toISOString() };
    }
    yeniSon[is] = dakika;
  }
  yeni.sonCalisma = yeniSon;
  yeni.sonTur = isler.join(",");
  yeni.sonKontrol = simdi.toISOString();
  /* 15 dakikada bir damga zorla yazılır, aradaki turlar sadece değişiklikte yazar */
  const zorla = simdi.getUTCMinutes() % 15 === 0;
  await durumYaz(env, d, yeni, zorla);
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
const kisalt = (t, n) => (t ? String(t).slice(0, n) : null);

async function tabloSiparisler(env, { baslangic, bitis } = {}) {
  const satirlar = [];
  let sayfa = 0, toplam = 0, sayfaSayisi = 1, eksik = null;
  while (sayfa < sayfaSayisi && sayfa < 10) {
    const p = new URLSearchParams({ size: "200", page: String(sayfa) });
    if (baslangic) p.set("startDate", String(baslangic));
    if (bitis) p.set("endDate", String(bitis));
    const r = await tyGet(env, `${TY_BASE}/order/sellers/${S(env)}/orders?${p}`);
    if (r.durum !== 200) { eksik = `sipariş sayfa ${sayfa} HTTP ${r.durum}${r.hata ? " / " + r.hata : ""}`; break; }
    toplam = r.veri?.totalElements || 0;
    sayfaSayisi = r.veri?.totalPages || 1;
    for (const o of (r.veri?.content || [])) {
      const l = (o.lines || [])[0] || {};
      const tutar = Number(o.totalPrice) || 0;
      const kom = Number(l.commission) || 0;
      const komTut = Math.round(tutar * kom) / 100;
      satirlar.push({
        no: o.orderNumber, saat: saatTR(o.orderDate),
        urun: kisalt(l.productName, 70),
        adet: (o.lines || []).reduce((a, x) => a + (Number(x.quantity) || 0), 0),
        tutar, brut: Number(o.grossAmount) || 0,
        durum: o.status, durumTr: DURUM_TR[o.status] || o.status,
        kargo: o.cargoProviderName || null,
        fatura: !!(o.invoiceLink || o.invoiceNumber),
        komisyon: kom, komisyonTutar: komTut,
        brutKatki: Math.round((tutar - komTut) * 100) / 100,
      });
    }
    sayfa++;
  }
  return {
    guncellenme: new Date().toISOString(),
    kapsam: eksik ? `${satirlar.length} sipariş okundu, EKSİK: ${eksik}`
                  : `${satirlar.length} / ${toplam} sipariş — tamamı`,
    tamam: !eksik && satirlar.length >= toplam,
    toplam, eksik, satirlar,
  };
}

/* V1 ile V2'nin alan yerleri farklı:
 *   V1: u.barcode, u.quantity, u.salePrice, u.onSale, u.brand (metin)
 *   V2: u.variants[0].barcode, .stock.quantity, .price.salePrice, .onSale,
 *       u.brand.name (nesne)
 * Bu eşleyici ikisini de doğru okur; yanlış sürümle boş tablo üretilmez.
 */
function urunSatiri(u) {
  const v = Array.isArray(u.variants) && u.variants.length ? u.variants[0] : null;
  const marka = u.brand && typeof u.brand === "object" ? u.brand.name : u.brand;
  const gorsel = Array.isArray(u.images) && u.images.length ? u.images[0].url : null;
  if (v) {
    return {
      model: u.productMainId || v.stockCode, barkod: v.barcode,
      ad: kisalt(u.title, 70), stok: Number(v.stock?.quantity) || 0,
      fiyat: Number(v.price?.salePrice) || 0, satista: !!v.onSale,
      marka: marka || null, komisyon: Number(v.commission) || null,
      kilitli: !!v.locked, arsiv: !!v.archived,
      kategori: u.category?.name || null, gorsel,
    };
  }
  return {
    model: u.productMainId || u.stockCode, barkod: u.barcode,
    ad: kisalt(u.title, 70), stok: Number(u.quantity) || 0,
    fiyat: Number(u.salePrice) || 0, satista: !!u.onSale,
    marka: marka || null, komisyon: null,
    kilitli: !!u.locked, arsiv: !!u.archived,
    kategori: u.categoryName || null, gorsel,
  };
}

async function tabloStok(env) {
  const satirlar = [];
  let sayfa = 0, toplam = 0, sayfaSayisi = 1, eksik = null, okunanSurum = null;
  while (sayfa < sayfaSayisi && sayfa < 14) {
    const r = await urunler(env, { sayfa, adet: 100 });
    okunanSurum = r.surum || null;
    if (r.durum !== 200) { eksik = `ürün sayfa ${sayfa} HTTP ${r.durum}${r.hata ? " / " + r.hata : ""}`; break; }
    toplam = r.veri?.totalElements || 0;
    sayfaSayisi = r.veri?.totalPages || 1;
    for (const u of (r.veri?.content || [])) satirlar.push(urunSatiri(u));
    sayfa++;
  }
  const satista = satirlar.filter((x) => x.satista);
  return {
    guncellenme: new Date().toISOString(),
    kapsam: eksik
      ? `${satirlar.length} ürün okundu, EKSİK: ${eksik}`
      : (okunanSurum === "v2"
          ? `${satirlar.length} / ${toplam} ONAYLI ürün — V2 servisi yalnızca onaylı ürünleri döner`
          : `${satirlar.length} / ${toplam} ürün — tamamı (V1)`),
    tamam: !eksik && satirlar.length >= toplam,
    surum: okunanSurum,
    toplam, satista: satista.length,
    kritik: satista.filter((x) => x.stok > 0 && x.stok <= 2).length,
    stoksuz: satista.filter((x) => x.stok === 0).length,
    eksik, satirlar,
  };
}

async function tabloBuybox(env, { enFazla = 250 } = {}) {
  const st = await tabloStok(env);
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
  { name: "trendyol_buybox", description: "Verilen barkodlar için buybox bilgisini okur (10'arlı gruplar).",
    inputSchema: { type: "object", properties: { barkodlar: { type: "array", items: { type: "string" } } }, required: ["barkodlar"] } },
  { name: "buybox_fiyat_hesabi", description: "Buybox icin fiyat dusurmenin brut ve net kar etkisini hesaplar. Alis maliyeti verilmezse net kar HESAPLANMAZ. Fiyat degistirmez, sadece hesaplar.",
    inputSchema: { type: "object", properties: { bizimFiyat: { type: "number" }, buyboxFiyat: { type: "number" }, komisyonOrani: { type: "number" }, alisMaliyeti: { type: "number" }, kargoMaliyeti: { type: "number" } }, required: ["bizimFiyat","buyboxFiyat","komisyonOrani"] } },
  { name: "tablo_siparisler", description: "Panel icin TAM siparis tablosu. Sayfalama Worker icinde doner, ozet satirlar dondurur. kapsam alani kac kaydin okundugunu soyler.",
    inputSchema: { type: "object", properties: { baslangic: { type: "number" }, bitis: { type: "number" } } } },
  { name: "tablo_stok", description: "Panel icin TAM urun/stok tablosu. 604 urunun tamami sayfa sayfa okunur, ozet satirlar doner.",
    inputSchema: { type: "object", properties: {} } },
  { name: "tablo_buybox", description: "Panel icin buybox tablosu: satistaki TUM urunler 10'arli gruplarla okunur. kapsam alani kac urun okundugunu soyler.",
    inputSchema: { type: "object", properties: { enFazla: { type: "number" } } } },
  { name: "sistem_durumu", description: "Bağlantı durumu, son başarılı kontrol, hata kayıtları ve bildirim geçmişi.",
    inputSchema: { type: "object", properties: {} } },
];

async function aracCalistir(env, ad, args = {}) {
  switch (ad) {
    case "trendyol_siparisler": return siparisler(env, args);
    case "trendyol_iadeler": return iadeler(env, args);
    case "trendyol_urunler": return urunler(env, args);
    case "trendyol_sorular": return sorular(env, args);
    case "trendyol_buybox": return buybox(env, args);
    case "buybox_fiyat_hesabi": return buyboxDegerlendir(args);
    case "tablo_siparisler": return tabloSiparisler(env, args);
    case "tablo_stok": return tabloStok(env);
    case "tablo_buybox": return tabloBuybox(env, args);
    case "sistem_durumu": return saglik(env);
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
    if (!yetkiVar(request, env)) {
      return json({ hata: "yetkisiz" }, 401);
    }
    if (u.pathname === "/durum") return json(await saglik(env));
    if (u.pathname === "/mcp" && request.method === "POST") {
      try { return await mcpIstek(request, env); }
      catch (e) { await hataKaydet(env, "mcp", e.message || e); return json({ hata: String(e) }, 500); }
    }
    return json({ hata: "bulunamadi" }, 404);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(turCalistir(env));
  },
};
