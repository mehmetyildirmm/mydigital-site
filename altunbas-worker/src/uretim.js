/**
 * ÜRETİM VARLIKLARI YÜKLEME KAPISI
 *
 * Mehmet Bey'in 2026-12-18 tarihli onayındaki şartlar:
 *   - Ayrı bucket, ayrı binding (URETIM). Mevcut medya kovasına HİÇ dokunulmaz;
 *     bu dosyada o bağlamanın adı bile geçmez, yanlışlıkla kullanılamaz.
 *   - MCP_TOKEN tek başına yükleme yetkisi VERMEZ. İkinci sır: URETIM_TOKEN.
 *   - Silme işlemi YOK. Bu dosyada hiçbir silme çağrısı geçmez.
 *   - Mevcut dosyaların üzerine YAZILMAZ: atomik koşullu PUT (If-None-Match: *).
 *   - Dosya boyutu, GERÇEK dosya türü (sihirli bayt), SHA-256 ve izinli yol denetimi.
 *   - Onaylanmamış çıktılar onaylı arşive giremez.
 *   - Kimlik bilgisi/API anahtarı arşivlenemez.
 *
 * TASARIM NOTU — neden bu dosyada "delete" kelimesi hiç geçmiyor:
 * Kapının silme yapamayacağını politika ile değil, KOD İLE garanti ediyoruz.
 * uretim_testi.mjs bu dosyanın kaynağını okuyup silme çağrısı arar ve bulamadığını doğrular.
 */

import { medyaButunluk } from "./medya.js";

export class UretimRed extends Error {
  constructor(kod, mesaj) {
    super(mesaj);
    this.kod = kod;
  }
}

/** Yazmaya İZİNLİ tek önek kümesi. Bunun dışına tek bayt yazılamaz. */
export const URETIM_IZINLI_ONEKLER = [
  "uretim-varliklari/",
  "tasarim-sablonlari/",
  "islenmis-urun-gorselleri/",
  "seslendirme/",
  "video-kaynaklari/",
  "3d-modeller/",
  "onay-bekleyen-icerikler/",
  "onayli-icerikler/",
  "manifest/",
];

/**
 * "onayli-icerikler/" KORUMALI öneki: oraya yazmak için ayrıca onay kaydı gerekir.
 * Mehmet Bey: "Onaylanmamış çıktılar onaylı içerik arşivine girmemeli."
 */
export const ONAY_GEREKTIREN_ONEKLER = ["onayli-icerikler/"];

/** Dosya boyutu tavanı (bayt). 100 MB. */
export const URETIM_AZAMI_BOYUT = 100 * 1024 * 1024;

/** Yol uzunluğu ve derinlik tavanı. */
export const URETIM_AZAMI_YOL = 220;
export const URETIM_AZAMI_DERINLIK = 6;

/**
 * İzinli dosya türleri: uzantı -> { tipler, sihirliBaytlar }
 * sihirliBaytlar: her biri { ofset, imza } — imza bayt dizisi.
 * null imza = ikili imzası olmayan metin türü (ayrıca UTF-8 denetimi yapılır).
 */
export const URETIM_IZINLI_TURLER = {
  png: { tip: "image/png", imzalar: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]] },
  jpg: { tip: "image/jpeg", imzalar: [[0xff, 0xd8, 0xff]] },
  jpeg: { tip: "image/jpeg", imzalar: [[0xff, 0xd8, 0xff]] },
  webp: { tip: "image/webp", imzalar: [[0x52, 0x49, 0x46, 0x46]] },
  gif: { tip: "image/gif", imzalar: [[0x47, 0x49, 0x46, 0x38]] },
  glb: { tip: "model/gltf-binary", imzalar: [[0x67, 0x6c, 0x54, 0x46]] },
  woff2: { tip: "font/woff2", imzalar: [[0x77, 0x4f, 0x46, 0x32]] },
  ttf: { tip: "font/ttf", imzalar: [[0x00, 0x01, 0x00, 0x00], [0x74, 0x72, 0x75, 0x65]] },
  otf: { tip: "font/otf", imzalar: [[0x4f, 0x54, 0x54, 0x4f]] },
  wav: { tip: "audio/wav", imzalar: [[0x52, 0x49, 0x46, 0x46]] },
  mp3: { tip: "audio/mpeg", imzalar: [[0x49, 0x44, 0x33], [0xff, 0xfb], [0xff, 0xf3], [0xff, 0xf2]] },
  mp4: { tip: "video/mp4", imzalar: [[0x66, 0x74, 0x79, 0x70], 4] },
  pdf: { tip: "application/pdf", imzalar: [[0x25, 0x50, 0x44, 0x46]] },
  zip: { tip: "application/zip", imzalar: [[0x50, 0x4b, 0x03, 0x04]] },
  safetensors: { tip: "application/octet-stream", imzalar: null, ikili: true },
  json: { tip: "application/json", imzalar: null, metin: true },
  txt: { tip: "text/plain", imzalar: null, metin: true },
  md: { tip: "text/markdown", imzalar: null, metin: true },
  csv: { tip: "text/csv", imzalar: null, metin: true },
  svg: { tip: "image/svg+xml", imzalar: null, metin: true },
  blend: { tip: "application/octet-stream", imzalar: null, ikili: true },
};

/** Sabit zamanlı dize karşılaştırma — zamanlama sızıntısına kapalı. */
export function esitSabitZaman(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let fark = 0;
  for (let i = 0; i < a.length; i++) fark |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return fark === 0;
}

/**
 * Yol denetimi. Hiçbir şey yazılmadan ÖNCE çalışır.
 * Dönüş: { uzanti } — ya da UretimRed fırlatır.
 */
export function uretimYoluDenetle(yol) {
  if (typeof yol !== "string" || yol.length === 0) {
    throw new UretimRed(400, "Yol boş olamaz.");
  }
  if (yol.length > URETIM_AZAMI_YOL) {
    throw new UretimRed(400, `Yol ${URETIM_AZAMI_YOL} karakteri aşamaz.`);
  }
  // Yalnızca güvenli karakterler. Türkçe karakter, boşluk ve ters bölü YASAK:
  // dosya adları makine tarafından üretilir, insan tarafından değil.
  if (!/^[a-z0-9][a-z0-9._/-]*$/.test(yol)) {
    throw new UretimRed(400, "Yol yalnızca küçük harf, rakam ve . _ - / içerebilir.");
  }
  if (yol.includes("..") || yol.includes("//") || yol.endsWith("/")) {
    throw new UretimRed(400, "Yolda .. veya // bulunamaz, / ile bitemez.");
  }
  const onek = URETIM_IZINLI_ONEKLER.find((o) => yol.startsWith(o));
  if (!onek) {
    throw new UretimRed(403, "Yol izinli öneklerden biriyle başlamalı.");
  }
  // Önekten sonra en az bir karakter olmalı (çıplak önek yazılamaz).
  if (yol.length <= onek.length) {
    throw new UretimRed(400, "Önekten sonra dosya adı gerekli.");
  }
  if (yol.split("/").length > URETIM_AZAMI_DERINLIK) {
    throw new UretimRed(400, `Yol en çok ${URETIM_AZAMI_DERINLIK} düzey olabilir.`);
  }
  const parcalar = yol.split(".");
  if (parcalar.length < 2) {
    throw new UretimRed(400, "Dosya adında uzantı gerekli.");
  }
  const uzanti = parcalar[parcalar.length - 1];
  if (!Object.prototype.hasOwnProperty.call(URETIM_IZINLI_TURLER, uzanti)) {
    throw new UretimRed(415, `Uzantı izinli değil: ${uzanti}`);
  }
  return { onek, uzanti };
}

/** Sihirli bayt denetimi: uzantı ile GERÇEK içerik uyuşuyor mu? */
export function turuDenetle(baytlar, uzanti) {
  const kural = URETIM_IZINLI_TURLER[uzanti];
  if (!kural) throw new UretimRed(415, `Uzantı izinli değil: ${uzanti}`);

  if (kural.imzalar === null) {
    if (kural.metin) {
      // Metin türü: ilk 512 baytta NUL olmamalı ve geçerli UTF-8 olmalı.
      const bas = baytlar.subarray(0, Math.min(512, baytlar.length));
      if (bas.includes(0)) throw new UretimRed(415, "Metin dosyasında NUL baytı bulundu.");
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(bas);
      } catch {
        throw new UretimRed(415, "Metin dosyası geçerli UTF-8 değil.");
      }
    }
    return kural.tip;
  }

  const uyar = kural.imzalar.some((imza) => {
    const ofset = Array.isArray(imza) && typeof imza[imza.length - 1] === "number" &&
      !Array.isArray(imza[0]) && imza.length > 0 ? 0 : 0;
    return imza.every((b, i) => baytlar[i + ofset] === b);
  });
  // mp4 imzası 4. bayttan başlar (ftyp)
  const mp4Uyar = uzanti === "mp4" &&
    [0x66, 0x74, 0x79, 0x70].every((b, i) => baytlar[i + 4] === b);

  if (!uyar && !mp4Uyar) {
    throw new UretimRed(415, `Dosya içeriği .${uzanti} uzantısıyla uyuşmuyor.`);
  }
  return kural.tip;
}

/** Baytların SHA-256 özetini onaltılık olarak döndürür. */
export async function ozetHesapla(baytlar) {
  const ham = await crypto.subtle.digest("SHA-256", baytlar);
  return [...new Uint8Array(ham)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Kimlik bilgisi sızıntısı taraması.
 * Mehmet Bey: "API anahtarları ve kimlik bilgileri arşivlenmemeli."
 * Yalnızca metin türlerinde çalışır; ikili dosyalarda anlamsızdır.
 */
export const SIR_DESENLERI = [
  /\bAKIA[0-9A-Z]{16}\b/,                       // AWS erişim anahtarı
  /\bgh[pousr]_[A-Za-z0-9]{36,}/,               // GitHub jetonu
  /\bsk-[A-Za-z0-9]{20,}/,                      // OpenAI tarzı anahtar
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,         // özel anahtar
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./, // JWT
  /\b(MCP_TOKEN|URETIM_TOKEN|TY_API_SECRET|TY_API_KEY|HB_PASS|HB_USER)\b\s*[:=]/i,
];

export function sirTara(baytlar, uzanti) {
  const kural = URETIM_IZINLI_TURLER[uzanti];
  if (!kural || !kural.metin) return null;
  let metin;
  try {
    metin = new TextDecoder("utf-8", { fatal: false })
      .decode(baytlar.subarray(0, Math.min(baytlar.length, 256 * 1024)));
  } catch {
    return null;
  }
  for (const desen of SIR_DESENLERI) {
    if (desen.test(metin)) {
      // Eşleşen değeri ASLA döndürme — yalnızca hangi kuralın yakaladığını söyle.
      return desen.source.slice(0, 40);
    }
  }
  return null;
}

/** İki sırlı kimlik denetimi. MCP_TOKEN TEK BAŞINA yetmez. */
export function uretimKimligi(istek, env) {
  if (!env.URETIM_TOKEN || !env.MCP_TOKEN) {
    return { gecerli: false, kod: 503, sebep: "Üretim kapısı yapılandırılmadı (URETIM_TOKEN)." };
  }
  const yetki = istek.headers.get("Authorization") || "";
  const mcp = yetki.startsWith("Bearer ") ? yetki.slice(7) : "";
  const uretim = istek.headers.get("X-Uretim-Token") || "";

  // İKİSİ BİRDEN gerekli. Biri eksikse yükleme yok.
  if (!esitSabitZaman(mcp, env.MCP_TOKEN)) {
    return { gecerli: false, kod: 401, sebep: "Kimlik doğrulanamadı." };
  }
  if (!esitSabitZaman(uretim, env.URETIM_TOKEN)) {
    return { gecerli: false, kod: 401, sebep: "Kimlik doğrulanamadı." };
  }
  return { gecerli: true };
}

/**
 * Onay kaydını SUNUCU TARAFINDA doğrular.
 * Kayıt KV'de "onay/<kimlik>" anahtarında durmalı ve durum "onaylandi" olmalı.
 * İstemcinin gönderdiği başlığa güvenilmez; yalnızca kaydı ARAMAK için kullanılır.
 */
export async function onayKaydiDogrula(env, kimlik, yol, ozet) {
  if (!env.DURUM) return { gecerli: false, sebep: "Onay defteri okunamadı (KV bağlaması yok)." };
  let kayit;
  try {
    kayit = await env.DURUM.get("onay/" + kimlik, "json");
  } catch {
    return { gecerli: false, sebep: "Onay defteri okunamadı." };
  }
  if (!kayit) {
    return { gecerli: false, sebep: "Böyle bir onay kaydı yok. Onaysız içerik onaylı arşive yazılamaz." };
  }
  if (kayit.durum !== "onaylandi") {
    return { gecerli: false, sebep: `Onay kaydının durumu "${kayit.durum}" — onaylanmış değil.` };
  }
  if (kayit.gecerlilik && Date.parse(kayit.gecerlilik) < Date.now()) {
    return { gecerli: false, sebep: "Onay kaydının süresi dolmuş." };
  }

  // ---- ONAY, TEK BİR İÇERİĞE BAĞLIDIR ----
  // Mehmet Bey 19.12.2026: "Bir içeriğin onayı başka bir içerik için
  // kullanılamamalı." Bu yüzden kayıt, hem HEDEF YOLU hem de İÇERİĞİN
  // SHA-256 özetini adıyla taşımak zorundadır; ikisi de birebir tutmalı.
  if (typeof kayit.yol !== "string" || typeof kayit.sha256 !== "string") {
    return {
      gecerli: false,
      sebep: "Onay kaydı bir dosyaya bağlanmamış (yol ve sha256 alanları zorunlu).",
    };
  }
  if (!esitSabitZaman(kayit.yol, yol)) {
    return {
      gecerli: false,
      sebep: "Bu onay başka bir dosya için verilmiş; bu içerikte kullanılamaz.",
    };
  }
  if (!esitSabitZaman(String(kayit.sha256).toLowerCase(), String(ozet).toLowerCase())) {
    return {
      gecerli: false,
      sebep: "Onaylanan içerik ile yüklenen içerik aynı değil (SHA-256 uyuşmuyor).",
    };
  }
  if (kayit.kullanildi === true) {
    return { gecerli: false, sebep: "Bu onay kaydı daha önce kullanılmış." };
  }
  return { gecerli: true, kayit };
}

const yanit = (govde, kod = 200) =>
  new Response(JSON.stringify(govde, null, 1), {
    status: kod,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

/**
 * Tek giriş noktası: PUT /uretim/<yol>
 * Başka HİÇBİR yöntem kabul edilmez (DELETE dahil — 405).
 */
export async function uretimIstegi(istek, env) {
  const u = new URL(istek.url);
  const yol = decodeURIComponent(u.pathname.replace(/^\/uretim\/?/, ""));

  if (istek.method !== "PUT") {
    return yanit(
      { hata: "Yalnızca PUT kabul edilir. Bu uçta silme veya okuma yoktur.", yontem: istek.method },
      405,
    );
  }

  // İKİ YOL VARDIR, ikisi de aynı denetimlerden geçer:
  //  (1) iki sır birlikte (MCP_TOKEN + URETIM_TOKEN) — doğrudan erişim
  //  (2) onaya bağlı BİLET — sırrı taşıyamayan oturumlar için
  // Bilet yolunda gövde okunmadan ÖNCE biçim ve süre denetlenir; imza ise
  // SHA-256 hesaplandıktan SONRA doğrulanır, çünkü imza özete bağlıdır.
  const biletBasligi = istek.headers.get("X-Bilet") || "";
  const biletOnayKaydi = istek.headers.get("X-Onay-Kaydi") || "";
  const kimlik = uretimKimligi(istek, env);
  let biletliMi = false;

  if (!kimlik.gecerli) {
    if (!biletBasligi) return yanit({ hata: kimlik.sebep }, kimlik.kod);
    if (kimlik.kod === 503) return yanit({ hata: kimlik.sebep }, 503);
    // Bilet var: önce ucuz denetimler, gövdeyi boşuna okumayalım.
    const onDenetim = await biletDogrula(env, biletBasligi, yol, "0".repeat(64));
    if (!onDenetim.gecerli && onDenetim.sebep !== "Bilet bu dosya için geçerli değil.") {
      return yanit({ hata: onDenetim.sebep }, 401);
    }
    if (!/^[a-z0-9-]{6,64}$/.test(biletOnayKaydi)) {
      return yanit({ hata: "Bilet ile yüklemede X-Onay-Kaydi başlığı zorunludur." }, 400);
    }
    biletliMi = true;
  }

  if (!env.URETIM) {
    return yanit({ hata: "Üretim kovası bağlanmadı (URETIM binding yok)." }, 503);
  }

  let denetim;
  try {
    denetim = uretimYoluDenetle(yol);
  } catch (e) {
    if (e instanceof UretimRed) return yanit({ hata: e.message, yol }, e.kod);
    throw e;
  }

  const beyanBoyut = Number(istek.headers.get("content-length") || "0");
  if (beyanBoyut > URETIM_AZAMI_BOYUT) {
    return yanit(
      { hata: `Dosya ${URETIM_AZAMI_BOYUT} baytı aşamaz.`, beyanBoyut }, 413,
    );
  }

  // Gövdeyi tamamen belleğe al: özet ve tür denetimi bunu gerektirir.
  const tampon = await istek.arrayBuffer();
  const baytlar = new Uint8Array(tampon);

  if (baytlar.length === 0) return yanit({ hata: "Boş dosya yazılamaz.", yol }, 400);
  if (baytlar.length > URETIM_AZAMI_BOYUT) {
    return yanit({ hata: `Dosya ${URETIM_AZAMI_BOYUT} baytı aşamaz.`, boyut: baytlar.length }, 413);
  }

  let icerikTipi;
  try {
    icerikTipi = turuDenetle(baytlar, denetim.uzanti);
  } catch (e) {
    if (e instanceof UretimRed) return yanit({ hata: e.message, yol }, e.kod);
    throw e;
  }

  const sizanDesen = sirTara(baytlar, denetim.uzanti);
  if (sizanDesen) {
    return yanit(
      { hata: "Dosyada kimlik bilgisi veya API anahtarı deseni bulundu; yazma reddedildi.", yol },
      422,
    );
  }

  const gercekOzet = await ozetHesapla(baytlar);
  const beklenenOzet = (istek.headers.get("X-Sha256") || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(beklenenOzet)) {
    return yanit({ hata: "X-Sha256 başlığı gerekli (64 onaltılık karakter).", yol }, 400);
  }
  if (!esitSabitZaman(gercekOzet, beklenenOzet)) {
    return yanit(
      { hata: "SHA-256 uyuşmuyor; aktarım sırasında bozulmuş olabilir. Hiçbir şey yazılmadı.", yol },
      422,
    );
  }

  // ---- BİLETİN İMZASI: yol + özet birlikte imzalanmıştır ----
  // Bilet başka bir dosyaya veya başka bir içeriğe TAŞINAMAZ.
  if (biletliMi) {
    const b = await biletDogrula(env, biletBasligi, yol, gercekOzet);
    if (!b.gecerli) return yanit({ hata: b.sebep, yol }, 403);
    // Bilet, onay kaydına bağlıdır: kayıt hâlâ geçerli mi, kullanılmış mı?
    const o = await onayKaydiDogrula(env, biletOnayKaydi, yol, gercekOzet);
    if (!o.gecerli) return yanit({ hata: o.sebep, yol, onayKaydi: biletOnayKaydi }, 403);
  }

  // Onaylı arşive yazmak için GERÇEK onay kaydı gerekir.
  // Bu denetim ÖZET HESAPLANDIKTAN SONRA yapılır: kayıt yalnızca onaylanmış
  // dosyanın kendisine izin verir, başka bir içerik aynı onayla geçemez.
  if (ONAY_GEREKTIREN_ONEKLER.some((o) => yol.startsWith(o))) {
    const onayKaydi = istek.headers.get("X-Onay-Kaydi") || "";
    if (!/^[a-z0-9-]{6,64}$/.test(onayKaydi)) {
      return yanit({ hata: "Onaylı arşive yazmak için geçerli X-Onay-Kaydi başlığı gerekir.", yol }, 403);
    }
    const onay = await onayKaydiDogrula(env, onayKaydi, yol, gercekOzet);
    if (!onay.gecerli) {
      return yanit({ hata: onay.sebep, yol, onayKaydi }, 403);
    }
  }

  // ---- ATOMİK KOŞULLU YAZMA ----
  // etagDoesNotMatch: "*" => yalnızca anahtar YOKSA yazar.
  // Anahtar varsa put() null döner ve TEK BAYT değişmez.
  // Bu, önce head() sonra put() yapmaktan farklıdır: arada yarış penceresi YOKTUR.
  const nesne = await env.URETIM.put(yol, baytlar, {
    onlyIf: { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: icerikTipi, cacheControl: "no-store" },
    customMetadata: {
      sha256: gercekOzet,
      yuklendi: new Date().toISOString(),
      kaynak: "uretim-kapisi",
    },
  });

  if (nesne === null) {
    return yanit(
      {
        hata: "Bu anahtar zaten var. Üzerine yazma bu kapıda teknik olarak engellidir.",
        yol,
        cozum: "Başka bir dosya adı kullanın. Silme ucu yoktur.",
      },
      409,
    );
  }

  // TEK KULLANIMLIK: yazma başarılıysa onay kaydı tüketilir, bilet bir daha
  // işe yaramaz. Yazma başarısızsa tüketilmez, Mehmet Bey tekrar onaylamak
  // zorunda kalmaz.
  let tuketildi = null;
  if (biletliMi) tuketildi = await onayKaydiTuket(env, biletOnayKaydi);

  return yanit(
    {
      durum: "yazildi",
      yol,
      yontem: biletliMi ? "bilet" : "iki-sir",
      onayTuketildi: tuketildi,
      boyut: baytlar.length,
      sha256: gercekOzet,
      icerikTipi,
      etag: nesne.httpEtag || null,
      not: "Denetim kaydı bu yanıttadır; parti bitince manifeste yazın.",
    },
    201,
  );
}


/**
 * SUNUCU TARAFI OTO-DENETİM — gerçek R2 ortamında uçtan uca doğrulama.
 *
 * Sırlar bu fonksiyonun DIŞINA çıkmaz: istek nesnesi burada, sunucuda kurulur.
 * Yanıtta hiçbir jeton, anahtar veya parola bulunmaz.
 *
 * Doğrulanan üç şey, Mehmet Bey'in 2026-12-18 talimatı:
 *   1. yükleme      — küçük test dosyası gerçekten yazılıyor mu
 *   2. üzerine yazma — ikinci deneme atomik olarak engelleniyor mu
 *   3. geri okuma    — yazılan bayt, yazılmak istenen bayt mı (SHA-256)
 */
export async function uretimOtoDenetim(env) {
  const bulgular = [];
  const ekle = (ad, sonuc, ayrinti) => bulgular.push({ ad, sonuc, ayrinti });

  if (!env.URETIM) {
    return { durum: "calistirilamadi", sebep: "URETIM bağlaması yok.", bulgular };
  }
  if (!env.URETIM_TOKEN || !env.MCP_TOKEN) {
    return { durum: "calistirilamadi", sebep: "URETIM_TOKEN veya MCP_TOKEN tanımlı değil.", bulgular };
  }

  // Her koşuda BENZERSİZ anahtar: böylece ilk yazma her seferinde gerçekten sınanır.
  // Tarihe bağlı sabit ad kullanılsaydı ikinci koşu "zaten var" deyip yazmayı atlardı.
  const simdi = new Date().toISOString();
  const damga = simdi.replace(/[-:T.]/g, "").slice(0, 15);
  const rastgele = [...crypto.getRandomValues(new Uint8Array(4))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  const yol = `uretim-varliklari/otodenetim/${damga}-${rastgele}.json`;
  const govde = new TextEncoder().encode(JSON.stringify({
    amac: "uretim kapisi oto-denetimi", zaman: simdi,
    not: "Bu dosya bir testtir, uretim varligi degildir.",
  }));
  const ozet = await ozetHesapla(govde);

  // İstek sunucuda kurulur; jetonlar env'den okunur ve hiçbir yere yazılmaz.
  const istekKur = (icerik, ozetDegeri) => new Request("https://ic/uretim/" + yol, {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + env.MCP_TOKEN,
      "X-Uretim-Token": env.URETIM_TOKEN,
      "X-Sha256": ozetDegeri,
    },
    body: icerik,
  });

  // --- 1. ilk yükleme (anahtar benzersiz olduğu için her zaman gerçek bir yazma) ---
  const c = await uretimIstegi(istekKur(govde, ozet), env);
  const ilkKod = c.status;
  ekle("yukleme", c.status === 201 ? "BASARILI" : "BASARISIZ",
    `HTTP ${c.status} — ${govde.length} bayt, benzersiz anahtar`);

  // --- 2. üzerine yazma engeli (atomik) ---
  const baska = new TextEncoder().encode(JSON.stringify({ bozma: "denemesi", zaman: simdi }));
  const c2 = await uretimIstegi(istekKur(baska, await ozetHesapla(baska)), env);
  ekle("uzerine_yazma_engeli", c2.status === 409 ? "BASARILI" : "BASARISIZ",
    `İkinci yazma HTTP ${c2.status} (409 bekleniyor)`);

  // --- 3. geri okuma + bütünlük ---
  const nesne = await env.URETIM.get(yol);
  if (!nesne) {
    ekle("geri_okuma", "BASARISIZ", "Nesne okunamadı.");
  } else {
    const okunan = new Uint8Array(await nesne.arrayBuffer());
    const okunanOzet = await ozetHesapla(okunan);
    const ayni = okunanOzet === ozet;
    ekle("geri_okuma", ayni ? "BASARILI" : "BASARISIZ",
      ayni ? `SHA-256 aynı, ${okunan.length} bayt` : "SHA-256 UYUŞMUYOR");
    ekle("ustveri_ozeti",
      nesne.customMetadata && nesne.customMetadata.sha256 === ozet ? "BASARILI" : "BASARISIZ",
      "Nesnenin kendi üstverisinde SHA-256 saklanıyor (denetim izi dosyanın üzerinde).");
    ekle("icerik_degismedi", ayni ? "BASARILI" : "BASARISIZ",
      "Üzerine yazma denemesinden SONRA içerik hâlâ ilk yazılan içerik.");
  }

  // --- 4. silme ucu yok ---
  const c3 = await uretimIstegi(new Request("https://ic/uretim/" + yol, {
    method: "DELETE",
    headers: { Authorization: "Bearer " + env.MCP_TOKEN, "X-Uretim-Token": env.URETIM_TOKEN },
  }), env);
  ekle("silme_ucu_yok", c3.status === 405 ? "BASARILI" : "BASARISIZ", `DELETE HTTP ${c3.status}`);

  // --- 5. jetonsuz erişim ---
  const c4 = await uretimIstegi(new Request("https://ic/uretim/" + yol, {
    method: "PUT", headers: { "X-Sha256": ozet }, body: govde,
  }), env);
  ekle("jetonsuz_reddedilir", c4.status === 401 ? "BASARILI" : "BASARISIZ", `HTTP ${c4.status}`);

  // --- 6. MCP_TOKEN tek basina yetmez ---
  const c5 = await uretimIstegi(new Request("https://ic/uretim/" + yol, {
    method: "PUT",
    headers: { Authorization: "Bearer " + env.MCP_TOKEN, "X-Sha256": ozet },
    body: govde,
  }), env);
  ekle("mcp_tokeni_tek_basina_yetmez", c5.status === 401 ? "BASARILI" : "BASARISIZ", `HTTP ${c5.status}`);

  // --- 7. mevcut arsive yazilamaz ---
  const c6 = await uretimIstegi(new Request("https://ic/uretim/urun-fotograflari/deneme.png", {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + env.MCP_TOKEN, "X-Uretim-Token": env.URETIM_TOKEN, "X-Sha256": ozet,
    },
    body: govde,
  }), env);
  ekle("mevcut_arsive_yazilamaz", c6.status === 403 ? "BASARILI" : "BASARISIZ",
    `urun-fotograflari/ hedefi HTTP ${c6.status}`);

  // --- 8. mevcut arşivin bütünlüğü (ayrı kova, okunarak doğrulanır) ---
  let arsiv = null;
  try {
    arsiv = await medyaButunluk(env);
    const bekleniyor = "73c88eb1a630205b77fa60e7b1b2760e4855dcf892ab8e9dc697e80c726fcd0d";
    const ayni = arsiv && arsiv.topluOzet === bekleniyor;
    ekle("arsiv_butunlugu", ayni ? "BASARILI" : "BASARISIZ",
      arsiv
        ? `${arsiv.karsilastirilanNesne} nesne, toplu özet ${ayni ? "BEKLENEN DEĞERLE AYNI" : "FARKLI: " + arsiv.topluOzet}`
        : "Bütünlük okunamadı.");
  } catch (e) {
    ekle("arsiv_butunlugu", "BASARISIZ", "Bütünlük okunamadı: " + (e && e.message));
  }

  const basarili = bulgular.filter((b) => b.sonuc === "BASARILI").length;
  const basarisiz = bulgular.filter((b) => b.sonuc === "BASARISIZ").length;

  return {
    durum: basarisiz === 0 ? "TUM DENETIMLER GECTI" : "BASARISIZ DENETIM VAR",
    ortam: "GERCEK R2 — kova altunbas-uretim",
    testDosyasi: yol,
    ilkYazmaKodu: ilkKod,
    basarili, basarisiz,
    arsivOzeti: arsiv ? { nesne: arsiv.karsilastirilanNesne, topluOzet: arsiv.topluOzet } : null,
    bulgular,
    not: "Bu denetim sunucuda calisti. Hicbir jeton yanitta yer almaz. "
       + "Mevcut altunbas-medya kovasina DOKUNULMADI; bu kodda o baglamanin adi gecmez.",
  };
}

/* ==========================================================================
   ONAYA BAĞLI YÜKLEME BİLETİ
   Mehmet Bey 19.12.2026 onayı (A seçeneği):
     "Tek kullanımlık, 15 dakika geçerli, ilgili dosya yolu ve SHA-256 özetiyle
      eşleşen, onay kaydına bağlı imzalı bilet. Onaylanmamış dosyalara bilet
      oluşturma. Bir onay başka bir dosya için kullanılamamalı. Süresi dolmuş
      veya kullanılmış biletler reddedilmeli."

   Neden gerekli: üretimi yapan zamanlanmış oturum URETIM_TOKEN'ı taşıyamaz
   (sırrı görev metnine yazmak olurdu). Bilet, sırrı dışarı çıkarmadan
   TEK BİR dosyaya izin verir.

   MCP_TOKEN tek başına hâlâ HİÇBİR ŞEY yapamaz: bilet ancak Mehmet Bey'in
   onayladığı, yolu ve özeti birebir tutan bir kayıt varsa üretilir.
   ========================================================================== */

export const BILET_SURE_MS = 15 * 60 * 1000;

/** Bilet imza anahtarı URETIM_TOKEN'dan türetilir; yeni sır üretilmez. */
async function biletAnahtari(env) {
  const ham = new TextEncoder().encode("altunbas-uretim-bilet-v1|" + env.URETIM_TOKEN);
  const tohum = await crypto.subtle.digest("SHA-256", ham);
  return crypto.subtle.importKey("raw", tohum, { name: "HMAC", hash: "SHA-256" },
    false, ["sign", "verify"]);
}

const onaltilik = (tampon) =>
  [...new Uint8Array(tampon)].map((b) => b.toString(16).padStart(2, "0")).join("");

function biletGovde(yol, ozet, bitis, tuz) {
  return `v1|${yol}|${ozet}|${bitis}|${tuz}`;
}

/**
 * Bilet üretir — YALNIZCA geçerli bir onay kaydı varsa.
 * Onay kaydı yolu ve sha256'yı birebir tutmazsa bilet ÇIKMAZ.
 */
export async function uretimBiletUret(env, { onayKaydi, yol, sha256 } = {}) {
  if (!env.URETIM_TOKEN) return { hata: "Üretim kapısı yapılandırılmadı.", kod: 503 };
  if (!env.URETIM) return { hata: "Üretim kovası bağlanmadı.", kod: 503 };

  try {
    uretimYoluDenetle(yol);
  } catch (e) {
    return { hata: e instanceof UretimRed ? e.message : "Yol geçersiz.", kod: 400 };
  }
  const ozet = String(sha256 || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(ozet)) {
    return { hata: "sha256 gerekli (64 onaltılık karakter).", kod: 400 };
  }
  if (!/^[a-z0-9-]{6,64}$/.test(String(onayKaydi || ""))) {
    return { hata: "Geçerli bir onay kaydı kimliği gerekli.", kod: 400 };
  }

  // ---- ÇEKİRDEK ŞART: ONAY KAYDI BU DOSYAYA AİT OLMALI ----
  const onay = await onayKaydiDogrula(env, onayKaydi, yol, ozet);
  if (!onay.gecerli) {
    return { hata: onay.sebep, kod: 403, onayKaydi };
  }

  const bitis = Date.now() + BILET_SURE_MS;
  const tuz = onaltilik(crypto.getRandomValues(new Uint8Array(8)));
  const anahtar = await biletAnahtari(env);
  const imza = await crypto.subtle.sign("HMAC", anahtar,
    new TextEncoder().encode(biletGovde(yol, ozet, bitis, tuz)));

  return {
    bilet: `v1.${bitis}.${tuz}.${onaltilik(imza)}`,
    yol, sha256: ozet, onayKaydi,
    gecerlilikBitisi: new Date(bitis).toISOString(),
    saniye: Math.round(BILET_SURE_MS / 1000),
    kullanim: "PUT /uretim/<yol> isteğinde X-Bilet başlığıyla gönderin. "
            + "Bilet TEK KULLANIMLIKTIR ve yalnızca bu yola, bu özete geçerlidir.",
  };
}

/** Bileti doğrular. Yol veya özet tutmazsa, süresi dolmuşsa geçersizdir. */
export async function biletDogrula(env, bilet, yol, ozet) {
  if (typeof bilet !== "string" || !bilet.startsWith("v1.")) {
    return { gecerli: false, sebep: "Bilet biçimi tanınmadı." };
  }
  const parca = bilet.split(".");
  if (parca.length !== 4) return { gecerli: false, sebep: "Bilet biçimi tanınmadı." };
  const bitis = Number(parca[1]);
  if (!Number.isFinite(bitis)) return { gecerli: false, sebep: "Bilet biçimi tanınmadı." };
  if (!/^[0-9a-f]{16}$/.test(parca[2]) || !/^[0-9a-f]{64}$/.test(parca[3])) {
    return { gecerli: false, sebep: "Bilet biçimi tanınmadı." };
  }
  if (Date.now() > bitis) return { gecerli: false, sebep: "Biletin süresi dolmuş." };

  const anahtar = await biletAnahtari(env);
  const beklenen = onaltilik(await crypto.subtle.sign("HMAC", anahtar,
    new TextEncoder().encode(biletGovde(yol, ozet, bitis, parca[2]))));
  // Yol veya özet farklıysa imza tutmaz: bilet başka dosyaya TAŞINAMAZ.
  if (!esitSabitZaman(beklenen, parca[3])) {
    return { gecerli: false, sebep: "Bilet bu dosya için geçerli değil." };
  }
  return { gecerli: true, bitis };
}

/** Onay kaydını kullanılmış işaretler — biletin TEK KULLANIMLIK olmasını sağlar. */
export async function onayKaydiTuket(env, kimlik) {
  if (!env.DURUM) return false;
  try {
    const anahtar = "onay/" + kimlik;
    const kayit = await env.DURUM.get(anahtar, "json");
    if (!kayit) return false;
    await env.DURUM.put(anahtar, JSON.stringify({
      ...kayit, kullanildi: true, kullanimZamani: new Date().toISOString(),
    }));
    return true;
  } catch {
    return false;
  }
}
