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
