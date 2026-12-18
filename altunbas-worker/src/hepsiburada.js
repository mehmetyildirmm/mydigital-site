/**
 * Hepsiburada SIT (test) entegrasyonu — SALT OKUNUR.
 *
 * Trendyol tarafından TAMAMEN AYRIDIR: ayrı sunucu listesi, ayrı beyaz liste,
 * ayrı Secret adları, ayrı KV anahtarları. Trendyol koduna dokunulmaz.
 *
 * GÜVENLİK:
 *  - Yalnızca SIT (test) sunucuları. CANLI Hepsiburada sunucuları beyaz listede
 *    YOKTUR; canlıya geçiş ayrı bir karar ve ayrı bir dağıtım gerektirir.
 *  - Yalnızca GET. Yazma, güncelleme, silme, fiyat/stok gönderme, sipariş
 *    paketleme, fatura yükleme, iade onaylama uçları beyaz listede YOKTUR.
 *  - Mevcut entegratöre (Cube Ajas) hiçbir şekilde dokunulmaz; bu bağlantı
 *    paralel ve salt okunurdur.
 *  - Kimlik bilgileri yalnızca Cloudflare Secrets'tan okunur. Hiçbir yanıtta,
 *    hata mesajında veya kayıtta geri döndürülmez.
 */

/* SADECE test ortamı. Canlı adresler (oms-external, listing-external, mpop)
   bilerek YOKTUR. */
export const HB_IZINLI_SUNUCULAR = new Set([
  "oms-external-sit.hepsiburada.com",
  "listing-external-sit.hepsiburada.com",
  "mpop-sit.hepsiburada.com",
]);

export const HB_OMS = "https://oms-external-sit.hepsiburada.com";
export const HB_LISTING = "https://listing-external-sit.hepsiburada.com";
export const HB_MPOP = "https://mpop-sit.hepsiburada.com";

/* Beyaz liste: varsayılan reddet. Her uç nokta GET'tir. */
export const HB_IZINLI_UCLAR = [
  {
    ad: "siparisler",
    yontem: "GET",
    kalip: /^\/orders\/merchantid\/[A-Za-z0-9-]{1,64}$/,
    parametreler: { offset: "sayi", limit: "sayi", beginDate: "tarih", endDate: "tarih", status: "metin" },
  },
  {
    ad: "siparis-detay",
    yontem: "GET",
    kalip: /^\/orders\/merchantid\/[A-Za-z0-9-]{1,64}\/ordernumber\/[A-Za-z0-9-]{1,64}$/,
    parametreler: {},
  },
  {
    ad: "listeler",
    yontem: "GET",
    kalip: /^\/listings\/merchantid\/[A-Za-z0-9-]{1,64}$/,
    parametreler: { offset: "sayi", limit: "sayi" },
  },
  {
    ad: "liste-sku",
    yontem: "GET",
    kalip: /^\/listings\/merchantid\/[A-Za-z0-9-]{1,64}\/sku\/[A-Za-z0-9._-]{1,64}$/,
    parametreler: {},
  },
  {
    ad: "kategoriler",
    yontem: "GET",
    kalip: /^\/product\/api\/categories\/get-all-categories$/,
    parametreler: { page: "sayi", size: "sayi", leaf: "mantik" },
  },
];

function hbParametreGecerli(tur, deger) {
  if (tur === "sayi") return /^\d{1,9}$/.test(deger);
  if (tur === "mantik") return deger === "true" || deger === "false";
  if (tur === "tarih") return /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(deger);
  if (tur === "metin") return /^[A-Za-z]{1,40}$/.test(deger);
  return false;
}

/** Varsayılan reddet. İzin verilen tek şey beyaz listedeki GET okumalarıdır. */
export function hbKapiDenetle(url, yontem) {
  let u;
  try { u = new URL(url); } catch { return { hata: "adres çözümlenemedi" }; }
  if (u.protocol !== "https:") return { hata: "yalnızca https" };
  if (!HB_IZINLI_SUNUCULAR.has(u.hostname)) {
    return { hata: `sunucu izinli değil (yalnızca SIT): ${u.hostname}` };
  }
  if (yontem !== "GET") return { hata: `yalnızca GET, istenen: ${yontem}` };

  const uc = HB_IZINLI_UCLAR.find((x) => x.yontem === yontem && x.kalip.test(u.pathname));
  if (!uc) return { hata: `izin verilmeyen uç nokta: ${yontem} ${u.pathname}` };

  for (const [ad, deger] of u.searchParams.entries()) {
    const tur = uc.parametreler[ad];
    if (!tur) return { hata: `izin verilmeyen parametre: ${ad}` };
    if (!hbParametreGecerli(tur, deger)) return { hata: `parametre değeri geçersiz: ${ad}` };
  }
  return { izin: true, uc: uc.ad };
}

/** Secret'lar tanımlı mı? Değerleri ASLA döndürmez, yalnızca var/yok. */
export function hbYapilandirildi(env) {
  return !!(env.HB_SIT_USER && env.HB_SIT_PASS && env.HB_SIT_MERCHANT);
}

export function hbEksikSecretlar(env) {
  const gerekli = ["HB_SIT_USER", "HB_SIT_PASS", "HB_SIT_MERCHANT", "HB_SIT_AGENT"];
  return gerekli.filter((k) => !env[k]);
}

function hbBasliklar(env) {
  /* Basic Authentication — destek ekibinin verdiği yöntem.
     btoa Cloudflare Workers çalışma zamanında vardır. */
  const kimlik = btoa(`${env.HB_SIT_USER}:${env.HB_SIT_PASS}`);
  return {
    Authorization: `Basic ${kimlik}`,
    "User-Agent": env.HB_SIT_AGENT || "altunbasbeyazesyamobilya_dev",
    Accept: "application/json",
  };
}

/* Geçici hatalarda yeniden deneme — Trendyol tarafıyla aynı mantık. */
const HB_GECICI = new Set([429, 500, 502, 503, 504]);
const HB_BEKLEMELER = [600, 1500];

/** Tek salt okunur GET. Kapıdan geçmeyen istek ağa ÇIKMAZ. */
export async function hbGet(env, url) {
  if (!hbYapilandirildi(env)) {
    return { durum: 0, hata: `Hepsiburada SIT yapılandırılmadı. Eksik: ${hbEksikSecretlar(env).join(", ")}` };
  }
  const karar = hbKapiDenetle(url, "GET");
  if (!karar.izin) return { durum: 0, hata: `kapı reddetti: ${karar.hata}` };

  let son = { durum: 0, hata: "istek yapılamadı" };
  for (let deneme = 0; deneme < HB_BEKLEMELER.length + 1; deneme++) {
    if (deneme > 0) await new Promise((x) => setTimeout(x, HB_BEKLEMELER[deneme - 1]));
    let y;
    try {
      y = await fetch(url, { method: "GET", headers: hbBasliklar(env) });
    } catch (e) {
      son = { durum: 0, hata: String(e && e.message || e).slice(0, 200), deneme: deneme + 1 };
      continue;
    }
    const ham = await y.text();
    let veri = null;
    try { veri = ham ? JSON.parse(ham) : null; } catch { /* JSON değilse ham kalır */ }
    son = {
      durum: y.status,
      veri,
      ham: veri ? null : ham.slice(0, 500),
      deneme: deneme + 1,
      uc: karar.uc,
    };
    if (!HB_GECICI.has(y.status)) return son;
  }
  return son;
}

const M = (env) => env.HB_SIT_MERCHANT;

export async function hbSiparisler(env, { limit = 20, offset = 0 } = {}) {
  const p = new URLSearchParams({ limit: String(Math.min(limit, 200)), offset: String(offset) });
  return hbGet(env, `${HB_OMS}/orders/merchantid/${M(env)}?${p}`);
}

export async function hbSiparisDetay(env, { siparisNo }) {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(String(siparisNo || ""))) {
    return { durum: 0, hata: "geçersiz sipariş numarası" };
  }
  return hbGet(env, `${HB_OMS}/orders/merchantid/${M(env)}/ordernumber/${siparisNo}`);
}

export async function hbListeler(env, { limit = 20, offset = 0 } = {}) {
  const p = new URLSearchParams({ limit: String(Math.min(limit, 200)), offset: String(offset) });
  return hbGet(env, `${HB_LISTING}/listings/merchantid/${M(env)}?${p}`);
}

export async function hbListeSku(env, { sku }) {
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(String(sku || ""))) {
    return { durum: 0, hata: "geçersiz sku" };
  }
  return hbGet(env, `${HB_LISTING}/listings/merchantid/${M(env)}/sku/${sku}`);
}

export async function hbKategoriler(env, { sayfa = 0, adet = 20 } = {}) {
  const p = new URLSearchParams({ page: String(sayfa), size: String(Math.min(adet, 100)) });
  return hbGet(env, `${HB_MPOP}/product/api/categories/get-all-categories?${p}`);
}

/**
 * Kimlik doğrulama ve servis erişim testi.
 * Her servisi tek tek dener ve HTTP kodunu açık açık raporlar.
 * HİÇBİR kimlik bilgisi döndürmez.
 */
export async function hbBaglantiTesti(env) {
  const eksik = hbEksikSecretlar(env);
  if (!hbYapilandirildi(env)) {
    return {
      yapilandirildi: false,
      eksikSecretlar: eksik,
      sonuc: "Secret'lar eksik, test yapılamadı.",
    };
  }
  const testler = [];
  const calistir = async (ad, aciklama, fn) => {
    const t0 = Date.now();
    const r = await fn();
    testler.push({
      ad, aciklama,
      durum: r.durum,
      sureMs: Date.now() - t0,
      sonuc: r.durum === 200 ? "BAŞARILI"
        : r.durum === 401 ? "KİMLİK DOĞRULAMA BAŞARISIZ"
        : r.durum === 403 ? "YETKİ YOK"
        : r.durum === 404 ? "UÇ NOKTA BULUNAMADI"
        : r.durum === 0 ? "İSTEK YAPILAMADI"
        : `HTTP ${r.durum}`,
      hata: r.hata || null,
      /* Yanıtın yalnızca ŞEKLİ raporlanır, içeriği değil. */
      yanitTipi: r.veri ? (Array.isArray(r.veri) ? "dizi" : typeof r.veri) : (r.ham ? "metin" : "boş"),
      kayitSayisi: Array.isArray(r.veri) ? r.veri.length
        : (r.veri && Array.isArray(r.veri.items) ? r.veri.items.length
        : (r.veri && Array.isArray(r.veri.content) ? r.veri.content.length : null)),
      govdeBasi: r.ham ? String(r.ham).slice(0, 160) : null,
    });
  };

  await calistir("siparisler", "GET /orders/merchantid/{id}", () => hbSiparisler(env, { limit: 5 }));
  await calistir("listeler", "GET /listings/merchantid/{id}", () => hbListeler(env, { limit: 5 }));
  await calistir("kategoriler", "GET /product/api/categories/get-all-categories", () => hbKategoriler(env, { adet: 5 }));

  const basarili = testler.filter((t) => t.durum === 200).length;
  return {
    yapilandirildi: true,
    ortam: "SIT (test) — canlı ortam DEĞİL",
    sunucular: [...HB_IZINLI_SUNUCULAR],
    kimlikYontemi: "Basic Authentication + User-Agent",
    testSayisi: testler.length,
    basarili,
    testler,
    sonuc: basarili === testler.length ? "Tüm servisler erişilebilir."
      : basarili === 0 ? "Hiçbir servise erişilemedi."
      : `${basarili}/${testler.length} servis erişilebilir.`,
    not: "SALT OKUNUR test. Hiçbir ürün, fiyat, stok veya sipariş değiştirilmedi. "
       + "Canlı Hepsiburada sunucuları beyaz listede yoktur. Mevcut entegratöre dokunulmadı.",
  };
}
