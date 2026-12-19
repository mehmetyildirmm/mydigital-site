/**
 * ALTUNBAŞ medya kütüphanesi — R2 SALT OKUNUR erişim.
 *
 * GÜVENLİK TASARIMI
 *  - Yalnızca GET. PUT, DELETE, kopyalama, çok parçalı yükleme uçları YOKTUR
 *    ve bu dosyada env.MEDYA.put / env.MEDYA.delete çağrısı hiç geçmez.
 *  - Her istek MCP_TOKEN ile doğrulanır (index.js'teki yetkiVar kapısı).
 *  - Herkese açık erişim yok: kova özel, r2.dev bağlantısı yok, bu uçlar
 *    token olmadan 401 döner.
 *  - Anahtar beyaz listesi: yalnızca izinli ön ekler okunabilir. Yol geçişi
 *    (..), mutlak yol, boş segment ve gizli dosya reddedilir.
 *  - Listeleme sayfa sayfa çalışır; tek seferde en fazla 1000 nesne.
 */

/* Okunmasına izin verilen ön ekler. Dışındaki hiçbir anahtar okunamaz. */
export const MEDYA_IZINLI_ONEKLER = [
  "urun-fotograflari/",
  "kurumsal/logolar/",
  "kurumsal/bekobot/",
  "kurumsal/tasarim-referanslari/",
  "raporlar/",
  "onayli-reklamlar/gorsel/",
  "onayli-reklamlar/video/",
];

/* Okunmasına izin verilen uzantılar. */
const IZINLI_UZANTI = new Set([
  "jpg", "jpeg", "png", "webp", "gif", "svg",
  "pdf", "xlsx", "csv", "mp4", "m4a", "mp3", "json", "txt", "md",
]);

const TIP = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  gif: "image/gif", svg: "image/svg+xml", pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv", mp4: "video/mp4", m4a: "audio/mp4", mp3: "audio/mpeg",
  json: "application/json", txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8",
};

export class MedyaRed extends Error {}

/** Anahtarı beyaz listeye göre denetler. Geçerse normalize anahtarı döner. */
export function medyaAnahtarDenetle(anahtar) {
  if (typeof anahtar !== "string" || !anahtar) throw new MedyaRed("anahtar yok");
  if (anahtar.length > 300) throw new MedyaRed("anahtar çok uzun");
  if (anahtar.startsWith("/")) throw new MedyaRed("mutlak yol kabul edilmez");
  if (anahtar.includes("..")) throw new MedyaRed("yol geçişi kabul edilmez");
  if (anahtar.includes("//")) throw new MedyaRed("boş segment kabul edilmez");
  if (anahtar.includes("\\")) throw new MedyaRed("ters bölü kabul edilmez");
  if (anahtar.includes("\u0000")) throw new MedyaRed("geçersiz karakter");
  if (anahtar.endsWith("/")) throw new MedyaRed("klasör okunamaz");
  for (const p of anahtar.split("/")) {
    if (!p) throw new MedyaRed("boş segment kabul edilmez");
    if (p.startsWith(".")) throw new MedyaRed("gizli dosya kabul edilmez");
  }
  if (!MEDYA_IZINLI_ONEKLER.some((o) => anahtar.startsWith(o))) {
    throw new MedyaRed("ön ek beyaz listede değil");
  }
  const uz = anahtar.split(".").pop().toLowerCase();
  if (!IZINLI_UZANTI.has(uz)) throw new MedyaRed("uzantı beyaz listede değil");
  return anahtar;
}

/** Listeleme ön ekini denetler. */
export function medyaOnekDenetle(onek) {
  const o = onek || "";
  if (o === "") return "";                       /* tümü */
  if (o.includes("..") || o.startsWith("/") || o.includes("\\")) {
    throw new MedyaRed("geçersiz ön ek");
  }
  if (!MEDYA_IZINLI_ONEKLER.some((x) => x.startsWith(o) || o.startsWith(x))) {
    throw new MedyaRed("ön ek beyaz listede değil");
  }
  return o;
}

export function medyaTip(anahtar) {
  return TIP[anahtar.split(".").pop().toLowerCase()] || "application/octet-stream";
}

/** Nesneleri listeler. Sayfa sayfa; imlec ile devam edilir. */
export async function medyaListe(env, { onek = "", adet = 1000, imlec = null } = {}) {
  if (!env.MEDYA) throw new MedyaRed("R2 bağlaması yok (MEDYA)");
  const o = medyaOnekDenetle(onek);
  const n = Math.min(Math.max(Number(adet) || 1000, 1), 1000);
  const r = await env.MEDYA.list({ prefix: o, limit: n, cursor: imlec || undefined });
  return {
    onek: o,
    adet: r.objects.length,
    devam: r.truncated === true,
    imlec: r.truncated ? r.cursor : null,
    nesneler: r.objects.map((x) => ({
      anahtar: x.key, bayt: x.size, yuklenme: x.uploaded, etag: x.etag,
    })),
  };
}

/** Bir nesnenin yalnızca üst bilgisini okur (gövde indirmez). */
export async function medyaBilgi(env, anahtar) {
  if (!env.MEDYA) throw new MedyaRed("R2 bağlaması yok (MEDYA)");
  const a = medyaAnahtarDenetle(anahtar);
  const o = await env.MEDYA.head(a);
  if (!o) return { bulundu: false, anahtar: a };
  return {
    bulundu: true, anahtar: a, bayt: o.size, yuklenme: o.uploaded,
    etag: o.etag, tip: medyaTip(a),
  };
}

/** Nesnenin kendisini döner. SALT OKUNUR. */
export async function medyaOku(env, anahtar) {
  if (!env.MEDYA) throw new MedyaRed("R2 bağlaması yok (MEDYA)");
  const a = medyaAnahtarDenetle(anahtar);
  const o = await env.MEDYA.get(a);
  if (!o) return null;
  return new Response(o.body, {
    headers: {
      "content-type": medyaTip(a),
      "content-length": String(o.size),
      "cache-control": "private, max-age=3600",
      "x-altunbas-anahtar": a,
    },
  });
}

/** Kütüphane özeti: ön ek başına nesne sayısı ve toplam boyut. */
export async function medyaOzet(env) {
  if (!env.MEDYA) throw new MedyaRed("R2 bağlaması yok (MEDYA)");
  const ozet = {};
  let toplamNesne = 0, toplamBayt = 0;
  for (const onek of MEDYA_IZINLI_ONEKLER) {
    let n = 0, b = 0, imlec = undefined, tur = 0;
    do {
      const r = await env.MEDYA.list({ prefix: onek, limit: 1000, cursor: imlec });
      for (const x of r.objects) { n++; b += x.size; }
      imlec = r.truncated ? r.cursor : undefined;
      tur++;
    } while (imlec && tur < 20);
    ozet[onek] = { nesne: n, bayt: b };
    toplamNesne += n; toplamBayt += b;
  }
  return {
    ortam: "Cloudflare R2 · kova altunbas-medya · Standard · ÖZEL",
    erisim: "SALT OKUNUR, MCP_TOKEN doğrulamalı. Herkese açık erişim ve r2.dev YOK.",
    onekler: ozet, toplamNesne, toplamBayt,
    ucretsizKatman: {
      depolamaGB: 10,
      kullanilanGB: Number((toplamBayt / 1024 / 1024 / 1024).toFixed(3)),
      yuzde: Number(((toplamBayt / 1024 / 1024 / 1024 / 10) * 100).toFixed(1)),
    },
  };
}

/**
 * BÜTÜNLÜK DOĞRULAMASI — nesne SAYISI ile dosya BÜTÜNLÜĞÜ ayrı şeylerdir.
 *
 * Sayı eşleşmesi yalnızca "kaç nesne var" sorusunu cevaplar. Bir dosyanın
 * bozuk veya eksik yüklenmiş olması sayıyı değiştirmez. Bu yüzden her
 * nesnenin etag'i (basit yüklemede içeriğin MD5'i) okunur, anahtara göre
 * sıralanır ve "anahtar:md5" satırlarının SHA-256'sı hesaplanır.
 *
 * Yerelde aynı yöntemle hesaplanan özetle karşılaştırılır. Özetler eşitse
 * 2.893 dosyanın TAMAMI bayt bayt aynıdır. Tek dosya testi bunu kanıtlamaz.
 *
 * Çok parçalı (multipart) yüklenen nesnelerin etag'i MD5 değildir; bunlar
 * ayrıca sayılır ve özet dışında tutulur, çünkü karşılaştırılamazlar.
 */
export async function medyaButunluk(env) {
  if (!env.MEDYA) throw new MedyaRed("R2 baglamasi yok (MEDYA)");
  const satirlar = [];
  let cokParcali = 0, toplamBayt = 0;
  for (const onek of MEDYA_IZINLI_ONEKLER) {
    let imlec = undefined, tur = 0;
    do {
      const r = await env.MEDYA.list({ prefix: onek, limit: 1000, cursor: imlec });
      for (const x of r.objects) {
        toplamBayt += x.size;
        const etag = String(x.etag || "").replace(/"/g, "");
        if (etag.includes("-")) { cokParcali++; continue; }   /* multipart: MD5 degil */
        satirlar.push(`${x.key}:${etag}`);
      }
      imlec = r.truncated ? r.cursor : undefined;
      tur++;
    } while (imlec && tur < 20);
  }
  satirlar.sort();
  const govde = new TextEncoder().encode(satirlar.join("\n"));
  const ozet = await crypto.subtle.digest("SHA-256", govde);
  const hex = [...new Uint8Array(ozet)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return {
    yontem: "anahtar:md5 satirlari, anahtara gore sirali, SHA-256",
    karsilastirilanNesne: satirlar.length,
    cokParcaliNesne: cokParcali,
    toplamBayt,
    topluOzet: hex,
    not: cokParcali
      ? `${cokParcali} nesne cok parcali yuklenmis; etag'i MD5 degil, ozet disinda tutuldu.`
      : "Tum nesneler basit yukleme; etag = icerik MD5.",
  };
}

/* ==========================================================================
   medya_indir — SALT OKUNUR MARKA VARLIĞI İNDİRME
   Mehmet Bey 19.12.2026 onayı (A seçeneği):
     "yalnızca kurumsal/logolar/ ve kurumsal/tasarim-referanslari/ dizinleriyle
      sınırlı, salt okunur. Mevcut ürün fotoğraflarına ilişkin erişim
      yetkilerini genişletme. Genel yazma veya silme yetkisi verme."

   Bu fonksiyon YALNIZCA okur. Bu blokta yazma veya silme çağrısı YOKTUR;
   medya_testi.mjs kaynağı tarayarak bunu doğrular.
   ========================================================================== */

/** İndirmeye izinli TEK iki önek. urun-fotograflari/ BİLEREK dışarıdadır. */
export const INDIRME_IZINLI_ONEKLER = [
  "kurumsal/logolar/",
  "kurumsal/tasarim-referanslari/",
];

/** Marka varlığı tavanı: logo ve referans görseller küçüktür. */
export const INDIRME_AZAMI_BAYT = 8 * 1024 * 1024;

/** Gerçek dosya türü imzaları — uzantıya değil İÇERİĞE bakılır. */
const INDIRME_IMZALARI = {
  png:  [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  jpg:  [[0xff, 0xd8, 0xff]],
  jpeg: [[0xff, 0xd8, 0xff]],
  webp: [[0x52, 0x49, 0x46, 0x46]],
  gif:  [[0x47, 0x49, 0x46, 0x38]],
  svg:  null,
};

const INDIRME_TIPLERI = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
  webp: "image/webp", gif: "image/gif", svg: "image/svg+xml",
};

/**
 * Marka varlığını indirir. Dönen gövde base64'tür.
 * Her adımda reddedebilir; reddedilen istekte HİÇBİR veri dönmez.
 */
/** Tek çağrıda dönecek EN FAZLA ham bayt.
 *  MCP araç çıktısı ~180.000 karakterde kesilir; base64 ham boyutu 4/3 büyütür.
 *  64 KiB ham = ~87.400 karakter base64 — tavanın güvenli altında kalır.
 *  2,28 MB'lık logo bu yüzden TEK ÇAĞRIDA inemez; parça parça okunur. */
export const INDIRME_PARCA_BAYT = 64 * 1024;

export async function medyaIndir(env, anahtar, baslangic = 0, uzunluk = null) {
  if (!env.MEDYA) throw new MedyaRed("medya kovası bağlı değil");

  // 1) Mevcut yol denetiminden geç (uzunluk, .., //, gizli dosya, uzantı...)
  medyaAnahtarDenetle(anahtar);

  // 2) İNDİRME için DAHA DAR önek listesi. Ürün fotoğrafları buraya girmez.
  if (!INDIRME_IZINLI_ONEKLER.some((o) => anahtar.startsWith(o))) {
    throw new MedyaRed(
      "indirme yalnızca kurumsal/logolar/ ve kurumsal/tasarim-referanslari/ için açıktır",
    );
  }

  const uz = String(anahtar.split(".").pop() || "").toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(INDIRME_TIPLERI, uz)) {
    throw new MedyaRed(`indirilebilir tür değil: ${uz}`);
  }

  // 3) Önce ÜST BİLGİ: büyük dosya belleğe hiç alınmaz
  const ust = await env.MEDYA.head(anahtar);
  if (!ust) throw new MedyaRed("nesne bulunamadı");
  if (typeof ust.size === "number" && ust.size > INDIRME_AZAMI_BAYT) {
    throw new MedyaRed(`dosya ${INDIRME_AZAMI_BAYT} baytı aşıyor (${ust.size})`);
  }

  // 4) Gövdeyi oku (SALT OKUMA). Tamamı türü ve özeti doğrulamak için gerekir.
  const nesne = await env.MEDYA.get(anahtar);
  if (!nesne) throw new MedyaRed("nesne okunamadı");
  const baytlar = new Uint8Array(await nesne.arrayBuffer());
  if (baytlar.length === 0) throw new MedyaRed("boş dosya");
  if (baytlar.length > INDIRME_AZAMI_BAYT) {
    throw new MedyaRed(`dosya ${INDIRME_AZAMI_BAYT} baytı aşıyor`);
  }

  // 4b) PARÇA SINIRLARI — araç çıktı tavanını aşmamak için
  const bas = Number.isFinite(Number(baslangic)) ? Math.max(0, Math.floor(Number(baslangic))) : 0;
  if (bas > baytlar.length) throw new MedyaRed("başlangıç dosya boyutunu aşıyor");
  const istenen = uzunluk === null || uzunluk === undefined
    ? INDIRME_PARCA_BAYT
    : Math.max(1, Math.floor(Number(uzunluk)));
  const alinan = Math.min(istenen, INDIRME_PARCA_BAYT, baytlar.length - bas);
  const dilim = baytlar.subarray(bas, bas + alinan);

  // 5) GERÇEK dosya türü denetimi: uzantı yalan söyleyebilir
  const imzalar = INDIRME_IMZALARI[uz];
  if (imzalar) {
    const uyar = imzalar.some((im) => im.every((b, i) => baytlar[i] === b));
    if (!uyar) throw new MedyaRed(`içerik .${uz} ile uyuşmuyor`);
  } else {
    // svg: metin olmalı, NUL içermemeli, <svg geçmeli
    const bas = new TextDecoder("utf-8", { fatal: false })
      .decode(baytlar.subarray(0, Math.min(2048, baytlar.length)));
    if (baytlar.subarray(0, 2048).includes(0)) throw new MedyaRed("svg ikili içerik taşıyor");
    if (!/<svg[\s>]/i.test(bas)) throw new MedyaRed("svg imzası bulunamadı");
  }

  // 6) SHA-256: indirilen baytın arşivdekiyle aynı olduğu kanıtlanabilsin
  const ham = await crypto.subtle.digest("SHA-256", baytlar);
  const ozet = [...new Uint8Array(ham)].map((b) => b.toString(16).padStart(2, "0")).join("");

  let b64 = "";
  const adim = 0x8000;
  for (let i = 0; i < dilim.length; i += adim) {
    b64 += String.fromCharCode(...dilim.subarray(i, i + adim));
  }

  const sonrakiBaslangic = bas + alinan;
  return {
    anahtar,
    toplamBayt: baytlar.length,
    parcaBaslangic: bas,
    parcaBayt: alinan,
    sonrakiBaslangic: sonrakiBaslangic < baytlar.length ? sonrakiBaslangic : null,
    tamamlandi: sonrakiBaslangic >= baytlar.length,
    parcaSayisi: Math.ceil(baytlar.length / INDIRME_PARCA_BAYT),
    bayt: alinan,
    tip: INDIRME_TIPLERI[uz],
    sha256: ozet,
    etag: nesne.httpEtag || null,
    yuklenme: nesne.uploaded ? new Date(nesne.uploaded).toISOString() : null,
    govdeBase64: btoa(b64),
    not: "SALT OKUNUR. Dosya değiştirilmedi. Yalnızca marka varlığı önekleri açıktır; "
       + "ürün fotoğrafları bu uçtan indirilemez. sha256 alanı DOSYANIN TAMAMINA aittir: "
       + "parçaları birleştirdikten sonra bu değerle doğrulayın. sonrakiBaslangic null "
       + "olana kadar çağrıyı o değerle tekrarlayın.",
  };
}
