/* ================================================================
 * MOBİL İŞLEM MERKEZİ — Mehmet Bey 19.12.2026 onayı
 *
 * Görev verme, Genel Müdüre talimat, içerik onaylama/reddetme/düzeltme.
 *
 * VERİ KÖPRÜSÜNDEN AYRIDIR. Köprü yalnızca okuma verisi taşır; bu dosya
 * yalnızca İŞLEM kuyruğu yazar. Hiçbiri diğerinin anahtarına dokunamaz.
 *
 * GÜVENLİK (hepsi kodda zorlanır):
 *  - Cloudflare Access JWT ZORUNLU. Jetonsuz istek reddedilir.
 *  - ROL KONTROLÜ SUNUCUDA: gorev.ver ve icerik.onayla yetkileri KV'deki
 *    rol kaydından okunur. Arayüzün gönderdiği hiçbir şeye güvenilmez.
 *  - Yalnızca KUYRUK_ANAHTARI'na yazar. Köprünün okuma anahtarına erişmez;
 *    test bu dosyada o anahtarın adını arar, bu yüzden burada YAZILMAZ.
 *  - TİCARİ İŞLEM YOK: fiyat, stok, ilan, sipariş, iade, reklam bütçesi
 *    değiştiremez; müşteriye mesaj gönderemez. Bu işlem türleri YOKTUR.
 *  - Tekrar gönderim koruması: her işlemin istemci anahtarı (istemciAnahtari)
 *    vardır; aynı anahtar iki kez işlenmez.
 *  - İşlem kaydı (denetim izi) her işlemde tutulur: kim, ne zaman, ne yaptı.
 *  - R2'ye erişimi yoktur; üretim bileti üretmez.
 * ================================================================ */

export const KUYRUK_ANAHTARI = "mobil:kuyruk";
export const KUYRUK_AZAMI = 80;                  /* bekleyen işlem tavanı */
export const ISLEM_AZAMI_BAYT = 40 * 1024;

/* İzinli personel kodları — uydurma hedefe görev açılamaz. */
export const PERSONEL_KODLARI = new Set([
  "genel-mudur", "trendyol", "hepsiburada", "akakce", "satinalma", "stok",
  "finans", "rapor", "sosyal", "grafik", "reklam", "musteri", "iade",
  "video", "teknoloji", "beko", "guvenlik", "kalite", "hafiza", "yetenek",
]);

/* İşlem türü -> gereken yetki. Listede olmayan tür REDDEDİLİR. */
export const ISLEM_TURLERI = {
  "gorev-ver":      { yetki: "gorev.ver",     ad: "Personele görev ver" },
  "gm-talimat":     { yetki: "gorev.ver",     ad: "Genel Müdüre talimat" },
  "icerik-onayla":  { yetki: "icerik.onayla", ad: "İçeriği onayla" },
  "icerik-reddet":  { yetki: "icerik.onayla", ad: "İçeriği reddet" },
  "duzeltme-iste":  { yetki: "icerik.onayla", ad: "Düzeltme iste" },
  "tasarim-onayla": { yetki: "tasarim.onayla", ad: "Tasarımı onayla" },
};

function metin(v, azami) {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t) return null;
  return t.length > azami ? t.slice(0, azami) : t;
}

/** İstek gövdesini denetler. Yetki kontrolü AYRI yapılır. */
export function islemDenetle(govde) {
  if (!govde || typeof govde !== "object" || Array.isArray(govde)) {
    return { hata: "govde bir nesne olmali" };
  }
  const izinli = new Set(["tur", "hedef", "baslik", "aciklama", "oncelik",
                          "istemciAnahtari", "ilgiliKayit"]);
  for (const ad of Object.keys(govde)) {
    if (!izinli.has(ad)) return { hata: `izin verilmeyen alan: ${ad}` };
  }
  const tur = metin(govde.tur, 30);
  if (!tur || !(tur in ISLEM_TURLERI)) {
    return { hata: `gecersiz islem turu. Gecerli: ${Object.keys(ISLEM_TURLERI).join(", ")}` };
  }
  const istemciAnahtari = metin(govde.istemciAnahtari, 80);
  if (!istemciAnahtari || !/^[A-Za-z0-9._-]{8,80}$/.test(istemciAnahtari)) {
    return { hata: "istemciAnahtari zorunlu (8-80 karakter, harf/rakam/.-_)" };
  }
  const baslik = metin(govde.baslik, 140);
  if (!baslik) return { hata: "baslik zorunlu" };

  let hedef = null;
  if (tur === "gorev-ver") {
    hedef = metin(govde.hedef, 40);
    if (!hedef || !PERSONEL_KODLARI.has(hedef)) {
      return { hata: "gecerli bir personel kodu zorunlu" };
    }
  } else if (tur === "gm-talimat") {
    hedef = "genel-mudur";
  } else {
    hedef = metin(govde.hedef, 90);   /* içerik işlemlerinde ilgili kayıt */
    if (!hedef) return { hata: "hedef kayit zorunlu" };
  }
  const oncelik = Number(govde.oncelik);
  if (govde.oncelik !== undefined && govde.oncelik !== null
      && (!Number.isInteger(oncelik) || oncelik < 1 || oncelik > 5)) {
    return { hata: "oncelik 1-5 arasinda tam sayi olmali" };
  }
  const temiz = {
    tur, hedef, baslik,
    aciklama: metin(govde.aciklama, 1200),
    oncelik: Number.isInteger(oncelik) ? oncelik : 3,
    istemciAnahtari,
    ilgiliKayit: metin(govde.ilgiliKayit, 90),
  };
  const bayt = new TextEncoder().encode(JSON.stringify(temiz)).length;
  if (bayt > ISLEM_AZAMI_BAYT) return { hata: `islem cok buyuk: ${bayt} bayt` };
  return { temiz };
}

/**
 * İşlemi kuyruğa yazar. ROL KONTROLÜ ÇAĞIRANDA DEĞİL BURADA yapılır.
 * @param kimlik { eposta }  Access'ten doğrulanmış kimlik
 * @param rolBilgisi { rol, yetkiler }  sunucuda KV'den okunmuş rol
 */
export async function islemAl(env, kimlik, rolBilgisi, govde) {
  if (!env.DURUM) return { hata: "KV baglantisi yok", kod: 503 };
  if (!kimlik || !kimlik.eposta) return { hata: "kimlik yok", kod: 401 };

  const d = islemDenetle(govde);
  if (d.hata) return { hata: d.hata, kod: 400 };

  /* SUNUCU TARAFI YETKI KONTROLU — arayuzun iddiasina GUVENILMEZ. */
  const gereken = ISLEM_TURLERI[d.temiz.tur].yetki;
  const yetkiler = Array.isArray(rolBilgisi && rolBilgisi.yetkiler) ? rolBilgisi.yetkiler : [];
  if (!yetkiler.includes(gereken)) {
    return { hata: `bu islem icin yetkiniz yok: ${gereken}`, kod: 403,
             gereken, islem: ISLEM_TURLERI[d.temiz.tur].ad };
  }

  let kuyruk = null;
  try { kuyruk = await env.DURUM.get(KUYRUK_ANAHTARI, { type: "json" }); } catch { kuyruk = null; }
  const liste = Array.isArray(kuyruk && kuyruk.islemler) ? kuyruk.islemler : [];

  /* TEKRAR GONDERIM KORUMASI: ayni istemci anahtari iki kez islenmez. */
  const varOlan = liste.find((x) => x.istemciAnahtari === d.temiz.istemciAnahtari);
  if (varOlan) {
    return { kod: 200, yazildi: false, tekrar: true, islemId: varOlan.islemId,
             durum: varOlan.durum, not: "Bu islem zaten alinmis (tekrar gonderim korumasi)." };
  }
  if (liste.length >= KUYRUK_AZAMI) {
    return { hata: `kuyruk dolu (${liste.length}); once bekleyenler islensin`, kod: 429 };
  }

  const simdi = new Date().toISOString();
  const islemId = `is-${simdi.replace(/[^0-9]/g, "").slice(0, 14)}-`
    + Math.random().toString(36).slice(2, 8);
  const kayit = {
    islemId, ...d.temiz, durum: "bekliyor",
    /* DENETIM IZI: kim, ne zaman. E-posta sirket ici kimliktir. */
    isteyen: kimlik.eposta, isteyenRol: (rolBilgisi && rolBilgisi.rol) || null,
    olusturma: simdi, islenme: null,
  };
  liste.push(kayit);
  const yeniKuyruk = { guncelleme: simdi, islemler: liste };
  try {
    await env.DURUM.put(KUYRUK_ANAHTARI, JSON.stringify(yeniKuyruk));
  } catch (e) {
    return { hata: `kuyruga yazilamadi: ${String(e && e.message || e)}`, kod: 503 };
  }
  return {
    kod: 201, yazildi: true, islemId, durum: "bekliyor",
    islem: ISLEM_TURLERI[d.temiz.tur].ad, hedef: d.temiz.hedef,
    kuyruktaBekleyen: liste.filter((x) => x.durum === "bekliyor").length,
    not: "Islem kuyruga alindi. Panele aktarimi zamanlanmis gorev yapar. "
       + "Hicbir ticari degisiklik yapilmadi; fiyat, stok, ilan, siparis, iade "
       + "ve reklam butcesi DEGISMEDI, musteriye mesaj GONDERILMEDI.",
  };
}

/** Kuyruğu okur (mobil uygulama kendi isteklerini görsün diye). */
export async function kuyrukOku(env) {
  if (!env.DURUM) return { islemler: [], yok: true };
  let kuyruk = null;
  try { kuyruk = await env.DURUM.get(KUYRUK_ANAHTARI, { type: "json" }); } catch { kuyruk = null; }
  const liste = Array.isArray(kuyruk && kuyruk.islemler) ? kuyruk.islemler : [];
  return {
    guncelleme: (kuyruk && kuyruk.guncelleme) || null,
    bekleyen: liste.filter((x) => x.durum === "bekliyor").length,
    islenen: liste.filter((x) => x.durum === "islendi").length,
    islemler: liste.slice(-30).reverse(),
  };
}

/**
 * Kuyruktaki işlemleri İŞLENDİ olarak imler. Aktarım görevi panele yazdıktan
 * sonra çağırır. YALNIZCA durum ve islenme alanlarını değiştirir; işlemin
 * içeriğine, isteyenine ve denetim izine DOKUNMAZ.
 */
export async function kuyrukIsle(env, args = {}) {
  if (!env.DURUM) return { hata: "KV baglantisi yok" };
  const kimlikler = Array.isArray(args.islemIdler) ? args.islemIdler : null;
  if (!kimlikler || kimlikler.length === 0) {
    return { hata: "islemIdler dizisi zorunlu" };
  }
  if (kimlikler.length > KUYRUK_AZAMI) return { hata: "cok fazla kimlik" };
  for (const x of kimlikler) {
    if (typeof x !== "string" || !/^is-\d{14}-[a-z0-9]{6}$/.test(x)) {
      return { hata: `gecersiz islem kimligi: ${String(x).slice(0, 40)}` };
    }
  }
  let kuyruk = null;
  try { kuyruk = await env.DURUM.get(KUYRUK_ANAHTARI, { type: "json" }); } catch { kuyruk = null; }
  const liste = Array.isArray(kuyruk && kuyruk.islemler) ? kuyruk.islemler : [];
  if (!liste.length) return { islenen: 0, bulunamayan: kimlikler, not: "kuyruk bos" };

  const simdi = new Date().toISOString();
  const hedef = new Set(kimlikler);
  let islenen = 0;
  for (const x of liste) {
    if (hedef.has(x.islemId) && x.durum === "bekliyor") {
      x.durum = "islendi"; x.islenme = simdi; islenen++;
      hedef.delete(x.islemId);
    } else if (hedef.has(x.islemId)) {
      hedef.delete(x.islemId);   /* zaten islenmis */
    }
  }
  if (islenen === 0) {
    return { islenen: 0, bulunamayan: [...hedef], not: "degisiklik yok, KV'ye yazilmadi" };
  }
  /* Kuyruğu 200 kayıtta tut: en eski işlenmişler düşer, bekleyenler KALIR. */
  const bekleyen = liste.filter((x) => x.durum === "bekliyor");
  const islenmis = liste.filter((x) => x.durum !== "bekliyor").slice(-150);
  try {
    await env.DURUM.put(KUYRUK_ANAHTARI,
      JSON.stringify({ guncelleme: simdi, islemler: [...islenmis, ...bekleyen] }));
  } catch (e) {
    return { hata: `kuyruk yazilamadi: ${String(e && e.message || e)}` };
  }
  return {
    islenen, bulunamayan: [...hedef], kalanBekleyen: bekleyen.length,
    not: "Yalnizca durum ve islenme alanlari degisti. Denetim izi korundu.",
  };
}
