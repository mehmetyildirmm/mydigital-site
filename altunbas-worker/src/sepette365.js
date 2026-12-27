/* Sepette365 katalog işleyici — SALT OKUNUR. Mevcut dakikalık zamanlayıcıya, ağır işlerin
 * (stok, buybox) olmadığı dakikalarda, onların kayıtları yazıldıktan SONRA eklenir.
 *
 * Tek kaynak: env.SEPETTE365_XML_URL (Secret; tanımlı değilse hiçbir şey yapılmaz).
 * Ücretsiz planda çağrı başına CPU 10 ms olduğu için tam dosya tek seferde
 * ayrıştırılmaz: 1) ham dosya KV'ye alınır, 2) her turda bir bayt dilimi
 * ayrıştırılır, 3) sonda birleştirilip YALNIZCA değiştiyse yayımlanır.
 * Yarım/bozuk kaynak eski kataloğu EZMEZ. Hata kayıtlarında adres YOKTUR.
 * XML ayrıştırıcı kütüphanesi yok: DTD/dış varlık hiç çözülmez.
 */
export const ANAHTAR = { ham: "sepette365:ham", durum: "sepette365:durum", katalog: "sepette365:katalog" };
export const SINIR = {
  azamiBayt: 12 * 1024 * 1024,   /* KV değer sınırı 25 MiB; pay bırakıldı */
  dilimBayt: 256 * 1024,
  yenilemeMs: 6 * 3600e3,
  bayatMs: 13 * 3600e3,          /* iki tur kaçarsa bayat */
  azamiDusus: 0.3,               /* ürün sayısı bir anda %30'dan fazla düşerse reddet */
};

export class KatalogHatasi extends Error {}
const hata = (kod) => new KatalogHatasi(kod);

const VARLIK = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const coz = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (tam, v) => {
  if (v[0] !== "#") return VARLIK[v.toLowerCase()];
  const n = v[1] === "x" || v[1] === "X" ? parseInt(v.slice(2), 16) : Number(v.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : "";
});

function ham(blok, ad) {
  const a = blok.indexOf("<" + ad + ">");
  if (a < 0) return "";
  const b = blok.indexOf("</" + ad + ">", a);
  if (b < 0) throw hata("bozuk-etiket");
  let s = blok.slice(a + ad.length + 2, b).trim();
  if (s.startsWith("<![CDATA[") && s.endsWith("]]>")) return s.slice(9, -3);
  return coz(s);
}
/* Düz metin: HTML etiketleri ve denetim karakterleri atılır. */
export const temizMetin = (s, boy = 200) => s
  .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ")
  .replace(/[<>\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, " ")
  .replace(/\s+/g, " ").trim().slice(0, boy);
const httpsAdres = (s) => /^https:\/\/[^\s"'<>\\]{4,500}$/i.test(s.trim()) ? s.trim() : null;
/* Varsayım: ondalık ayırıcı tek, binlik ayırıcı yok. Uymayan fiyat null kalır. */
const fiyatKurus = (s) => /^\d{1,9}([.,]\d{1,2})?$/.test(s) ? Math.round(Number(s.replace(",", ".")) * 100) : null;

/* Açıklama/özellik blokları hiç saklanmaz; içlerindeki <id> vb. alan okumayı bozmasın. */
function agirAlanlariAt(b) {
  for (const ad of ["description", "detail", "attributes"]) {
    const a = b.indexOf("<" + ad + ">");
    if (a < 0) continue;
    const s = b.indexOf("</" + ad + ">", a);
    if (s < 0) throw hata("bozuk-etiket");
    b = b.slice(0, a) + b.slice(s + ad.length + 3);
  }
  return b;
}

/* Satır: [id, barkod, ürünKodu, ad, marka, kategori, fiyatKurus, para, aktif, adet, adres, görsel]
   listPrice ve in_discount BİLEREK alınmaz: kampanya/indirim kanıtı değildir. */
export function urunSatiri(blok) {
  const b = agirAlanlariAt(blok);
  const id = ham(b, "id").trim();
  if (!/^[\w.-]{1,40}$/.test(id)) throw hata("urun-id");
  const aktif = ham(b, "active").trim();
  if (aktif !== "0" && aktif !== "1") throw hata("aktif-alani");
  const q = ham(b, "quantity").trim();
  const para = ham(b, "currency").trim().toUpperCase();
  return [id, temizMetin(ham(b, "barcode"), 40), temizMetin(ham(b, "productCode"), 60),
    temizMetin(ham(b, "name")), temizMetin(ham(b, "brand"), 60), temizMetin(ham(b, "category"), 100),
    fiyatKurus(ham(b, "price").trim()), /^[A-Z]{2,3}$/.test(para) ? para : null,
    aktif === "1" ? 1 : 0, /^\d{1,7}$/.test(q) ? Number(q) : null,
    httpsAdres(ham(b, "url")), httpsAdres(ham(b, "image1"))];
}

export function bloklariAyristir(metin) {
  const satirlar = [];
  let i = 0;
  for (;;) {
    const a = metin.indexOf("<product>", i);
    if (a < 0) break;
    const b = metin.indexOf("</product>", a);
    if (b < 0) throw hata("yarim-urun");
    satirlar.push(urunSatiri(metin.slice(a + 9, b)));
    i = b + 10;
  }
  return satirlar;
}

/* Dosyanın başı ve sonu: boş, HTML hata sayfası, DTD veya yarım indirme burada elenir. */
export function zarfDenetle(bayt) {
  if (!bayt.byteLength) throw hata("bos");
  if (bayt.byteLength > SINIR.azamiBayt) throw hata("cok-buyuk");
  const d = new TextDecoder();
  const bas = d.decode(bayt.subarray(0, 4096));
  const kok = bas.indexOf("<products");
  if (kok < 0) throw hata("kok-yok");
  if (/<!DOCTYPE|<!ENTITY/i.test(bas.slice(0, kok))) throw hata("dtd-yasak");
  if (!d.decode(bayt.subarray(Math.max(0, bayt.byteLength - 64))).trimEnd().endsWith("</products>")) throw hata("yarim-dosya");
}

const KAPANIS = new TextEncoder().encode("</product>");
function sonKapanis(b) {
  dis: for (let i = b.length - KAPANIS.length; i >= 0; i--) {
    for (let j = 0; j < KAPANIS.length; j++) if (b[i + j] !== KAPANIS[j]) continue dis;
    return i + KAPANIS.length;
  }
  return 0;
}

export const STOK_ETIKETI = "Sepette365 XML kaynak stoğu; fiziksel mağaza stoğu DEĞİLDİR. \"Kaynak stoklu\" satışa hazır anlamına gelmez (fiyatı eksik olabilir).";

/* Çeyiz grupları — ÖNERİ KURAL (yönetim onayı ve gerçek XML kategorileriyle doğrulama bekliyor).
   Grup YALNIZ kategori alanından seçilir (ürün adından tahmin yok); model = productCode. Sıra önemlidir. */
const CEYIZ_DISI = /aksesuar|yedek|parcalari|deterjan|filtre|sehpa|aparat/;
export const CEYIZ_GRUPLARI = [
  /* Paket önce gelir: set, tekil beyaz eşya adetlerine KATILMAZ. */
  ["ceyizSetleri", /ceyiz/],
  ["buzdolabi", /buzdolab/], ["camasirMakinesi", /camasir (yikama )?(ve |- ?)?(kurutma(li)? )?makin/],
  ["bulasikMakinesi", /bulasik/], ["kurutmaMakinesi", /kurutma makin|kurutucu/],
  ["kucukEvAletleri", /mikrodalga|kahve|cay mak|utu\b|utuler|tost|blender|mikser|fritoz|air ?fryer|su isitici|kettle/],
  ["pisirme", /firin|ocak|davlumbaz|aspirator|ankastre set/],
  ["televizyon", /televizyon|\btv\b/], ["supurge", /supurge/],
];
const sade = (s) => String(s || "").toLocaleLowerCase("tr-TR").replace(/ı/g, "i")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
export const ceyizGrubu = (kategori) => {
  const k = sade(kategori);
  return !k || CEYIZ_DISI.test(k) ? null : CEYIZ_GRUPLARI.find(([, d]) => d.test(k))?.[0] ?? null;
};

const fiyatEksik = (s) => s[6] === null || s[6] <= 0 || s[7] !== "TRY";

export function ceyizSayimi(satirlar) {
  const gruplar = Object.fromEntries(CEYIZ_GRUPLARI.map(([g]) => [g, { urun: 0, kaynakStoklu: 0, kaynakStokluFiyatsiz: 0, model: 0, modelsiz: 0 }]));
  const modeller = new Map(), disi = new Map();
  let kategorisiz = 0, kapsamDisi = 0;
  for (const s of satirlar) {
    const g = ceyizGrubu(s[5]);
    if (!g) {
      if (!s[5]) kategorisiz++;
      else { kapsamDisi++; disi.set(s[5], (disi.get(s[5]) || 0) + 1); }
      continue;
    }
    gruplar[g].urun++;
    if (s[8] && s[9] > 0) {
      gruplar[g].kaynakStoklu++;
      if (fiyatEksik(s)) gruplar[g].kaynakStokluFiyatsiz++;
    }
    const m = sade(s[2]);
    if (!m) gruplar[g].modelsiz++;
    else modeller.set(g, (modeller.get(g) || new Set()).add(m));
  }
  for (const [g, m] of modeller) gruplar[g].model = m.size;
  return { kural: "oneri-onay-bekliyor", gruplar, kategorisiz, kapsamDisi,
    kapsamDisiKategoriler: [...disi].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([ad, urun]) => ({ ad, urun })) };
}

export function birlestir(satirlar, onceki) {
  if (!satirlar.length) throw hata("urun-yok");
  const idler = new Set(), barkod = new Map();
  for (const s of satirlar) {
    if (idler.has(s[0])) throw hata("id-cakismasi");
    idler.add(s[0]);
    if (s[1]) barkod.set(s[1], (barkod.get(s[1]) || 0) + 1);
  }
  if (onceki && satirlar.length < onceki.satirlar.length * (1 - SINIR.azamiDusus)) throw hata("supheli-dusus");
  const sayim = { urun: satirlar.length, kaynakStoklu: 0, kaynakStokluFiyatsiz: 0, aktifStoksuz: 0, aktifStokBilinmiyor: 0,
    pasif: 0, pasifStoklu: 0, fiyatsiz: 0, barkodsuz: 0, cakisanBarkod: 0 };
  for (const s of satirlar) {
    if (!s[1]) sayim.barkodsuz++;
    if (!s[8]) { sayim.pasif++; if (s[9] > 0) sayim.pasifStoklu++; }
    else if (s[9] === null) sayim.aktifStokBilinmiyor++;
    else if (s[9] > 0) { sayim.kaynakStoklu++; if (fiyatEksik(s)) sayim.kaynakStokluFiyatsiz++; } else sayim.aktifStoksuz++;
    if (fiyatEksik(s)) sayim.fiyatsiz++;
  }
  /* Çakışan barkodla eşleme YAPILMAZ; anahtar her zaman id'dir. */
  const cakisan = [...barkod].filter(([, n]) => n > 1).map(([k]) => k);
  sayim.cakisanBarkod = cakisan.length;
  satirlar.sort((a, b) => a[0] < b[0] ? -1 : 1);
  return { sayim, ceyiz: ceyizSayimi(satirlar), cakisanBarkodlar: cakisan, satirlar };
}

/* Her çağrı TEK adım yapar. Dönüş: {adim} — adres veya ürün verisi içermez. */
export async function sepette365Adimi(env, { getir = fetch, simdi = Date.now() } = {}) {
  if (!env.SEPETTE365_XML_URL || !env.DURUM) return { adim: "kapali" };
  const kv = env.DURUM;
  const d = (await kv.get(ANAHTAR.durum, "json")) || {};
  const yaz = (v) => kv.put(ANAHTAR.durum, JSON.stringify({ ozet: d.ozet, ...v }));
  const basarisiz = async (e) => {
    const kod = e instanceof KatalogHatasi ? e.message : "kaynak-okunamadi";
    await yaz({ sonDeneme: simdi, sonKontrol: d.sonKontrol, hata: kod, kaynakIzi: d.kaynakIzi });
    return { adim: "hata", hata: kod };
  };
  try {
    if (!d.nesil) {
      if (d.sonDeneme && simdi - d.sonDeneme < SINIR.yenilemeMs) return { adim: "bekle" };
      if (!/^https:\/\//.test(env.SEPETTE365_XML_URL)) throw hata("adres-https-degil");
      /* İz, ağır işten ÖNCE: CPU sınırında kesilirse her dakika yeniden indirilmez. */
      await yaz({ sonDeneme: simdi, sonKontrol: d.sonKontrol, kaynakIzi: d.kaynakIzi, hata: "indirme-tamamlanamadi" });
      const r = await getir(env.SEPETTE365_XML_URL, { redirect: "manual", signal: AbortSignal.timeout(20000) });
      if (r.status !== 200) throw hata("http-" + r.status);
      if (Number(r.headers.get("content-length")) > SINIR.azamiBayt) throw hata("cok-buyuk");
      const izi = r.headers.get("etag") || r.headers.get("last-modified");
      if (izi && izi === d.kaynakIzi) {
        await r.body?.cancel();
        await yaz({ sonDeneme: simdi, sonKontrol: simdi, kaynakIzi: izi });
        return { adim: "degismedi" };
      }
      const bayt = new Uint8Array(await r.arrayBuffer());
      zarfDenetle(bayt);
      await kv.put(ANAHTAR.ham, bayt, { metadata: { nesil: simdi }, expirationTtl: 86400 });
      await yaz({ ...d, hata: undefined, sonDeneme: simdi, nesil: simdi, ofset: 0, satirlar: [], yeniIz: izi });
      return { adim: "indirildi" };
    }
    if (simdi - d.nesil > 5 * 3600e3) throw hata("tur-zaman-asimi");
    const h = await kv.getWithMetadata(ANAHTAR.ham, "arrayBuffer");
    if (!h.value || h.metadata?.nesil !== d.nesil) return { adim: "bekle" }; /* KV henüz yayılmadı */
    const tum = new Uint8Array(h.value);
    if (d.ofset >= 0) {
      let boy = SINIR.dilimBayt, son = 0;
      while (!(son = sonKapanis(tum.subarray(d.ofset, d.ofset + boy))) && d.ofset + boy < tum.length) boy *= 2;
      if (son) {
        d.satirlar.push(...bloklariAyristir(new TextDecoder().decode(tum.subarray(d.ofset, d.ofset + son))));
      }
      d.ofset = son && d.ofset + boy < tum.length ? d.ofset + son : -1;
      await yaz(d);
      return { adim: "dilim", urun: d.satirlar.length };
    }
    const onceki = await kv.get(ANAHTAR.katalog, "json");
    const yeni = birlestir(d.satirlar, onceki);
    const degisti = !onceki || JSON.stringify(onceki.satirlar) !== JSON.stringify(yeni.satirlar)
      || JSON.stringify(onceki.ceyiz) !== JSON.stringify(yeni.ceyiz); /* kural değişirse sayım da yenilenir */
    if (degisti) await kv.put(ANAHTAR.katalog, JSON.stringify({ degisti: simdi, ...yeni }));
    await yaz({ sonDeneme: d.sonDeneme, sonKontrol: d.sonDeneme, kaynakIzi: d.yeniIz,
      ozet: { degisti: degisti ? simdi : onceki.degisti, sayim: yeni.sayim, ceyiz: yeni.ceyiz } });
    return { adim: "bitti", degisti, sayim: yeni.sayim };
  } catch (e) {
    return basarisiz(e);
  }
}

/* Yetkili mobil/ofis görünümü için okuma. Kaynağa istek atmaz. */
export async function sepette365Ozeti(env, simdi = Date.now()) {
  const d = (await env.DURUM.get(ANAHTAR.durum, "json")) || {};
  /* Tam katalog okunmaz: özet, küçük durum belgesinde tutulur. */
  const k = d.ozet;
  const ilerleme = { sonDeneme: d.sonDeneme ?? null, islenen: d.nesil ? d.satirlar.length : null };
  if (!k) return { bagli: false, uyari: "Sepette365 kataloğu henüz alınmadı.", hata: d.hata ?? null, ...ilerleme,
    anahtarTanimli: !!env.SEPETTE365_XML_URL };
  return { bagli: true, ...ilerleme, anahtarTanimli: !!env.SEPETTE365_XML_URL, kaynak: "Sepette365 XML", sonKontrol: d.sonKontrol ?? null, degisti: k.degisti,
    bayat: !d.sonKontrol || simdi - d.sonKontrol > SINIR.bayatMs, hata: d.hata ?? null, sayim: k.sayim, ceyiz: k.ceyiz ?? null,
    stokTuru: "kaynak-xml", fizikselMagazaStogu: false, stokEtiketi: STOK_ETIKETI };
}

/* ---- Ürün okuma (MCP aracı sepette365_urunler) — SALT OKUNUR. Kaynağa istek atmaz, KV'ye yazmaz.
   Dönen alanlar BİLEREK sayılıdır: görsel, liste fiyatı, indirim, maliyet ve XML adresi yoktur. */
export const URUN_SAYFA_AZAMI = 50;
/* Arama sadeleştirmesi: sade() satır başına pahalı (NFD); 10 ms CPU sınırı için hafif eşleme. */
const HARF = { "ç": "c", "ğ": "g", "ı": "i", "ö": "o", "ş": "s", "ü": "u", "â": "a", "î": "i", "û": "u", "\u0307": "" };
const aramaMetni = (s) => s.toLowerCase().replace(/[çğıöşüâîû\u0307]/g, (h) => HARF[h]);
const SUZGEC = {
  grup: ["tumu", ...CEYIZ_GRUPLARI.map(([g]) => g), "diger"],
  aktif: ["tumu", "aktif", "pasif"],
  stok: ["tumu", "stoklu", "stoksuz", "bilinmiyor"],
};
const ALANLAR = new Set([...Object.keys(SUZGEC), "ara", "sayfa", "boyut"]);

function girdi(a) {
  if (a === null || typeof a !== "object" || Array.isArray(a)) return { hataliAlan: "girdi" };
  const fazla = Object.keys(a).find((k) => !ALANLAR.has(k));
  if (fazla !== undefined) return { hataliAlan: "bilinmeyen-alan" };
  const g = {};
  for (const [ad, izinli] of Object.entries(SUZGEC)) {
    g[ad] = a[ad] ?? "tumu";
    if (!izinli.includes(g[ad])) return { hataliAlan: ad };
  }
  g.sayfa = a.sayfa ?? 1;
  g.boyut = a.boyut ?? URUN_SAYFA_AZAMI;
  if (!Number.isInteger(g.sayfa) || g.sayfa < 1 || g.sayfa > 100000) return { hataliAlan: "sayfa" };
  if (!Number.isInteger(g.boyut) || g.boyut < 1 || g.boyut > URUN_SAYFA_AZAMI) return { hataliAlan: "boyut" };
  const ara = a.ara ?? "";
  if (typeof ara !== "string" || ara.length > 60) return { hataliAlan: "ara" };
  g.ara = aramaMetni(ara).replace(/\s+/g, " ").trim();
  return g;
}

/* XML adresinin kendisi veya içindeki anahtar, ürün bağlantısında ASLA dışarı çıkmaz. */
function gizliParcalar(adres) {
  try {
    const u = new URL(adres);
    return [adres, u.pathname, ...u.searchParams.values()].filter((p) => p.length >= 6);
  } catch (_) { return []; }
}

/* BekoBot: yalniz HB'de bulunan ilanlara ad vermek icin model/ad/barkod (salt okunur KV). */
export async function sepette365AdKaynagi(env) {
  const k = await env.DURUM.get(ANAHTAR.katalog, "json");
  return (k?.satirlar ?? []).map((s) => ({ model: s[2], ad: s[3], barkod: s[1] }));
}

export async function sepette365Urunler(env, args = {}, simdi = Date.now()) {
  const g = girdi(args);
  if (g.hataliAlan) return { hata: "gecersiz-girdi", alan: g.hataliAlan };
  let k, d;
  try {
    k = await env.DURUM.get(ANAHTAR.katalog, "json");
    d = (await env.DURUM.get(ANAHTAR.durum, "json")) || {};
  } catch (_) { return { bagli: false, hata: "katalog-okunamadi" }; }
  if (!k || !Array.isArray(k.satirlar)) return { bagli: false, hata: d.hata ?? "katalog-yok" };

  const gizli = gizliParcalar(env.SEPETTE365_XML_URL || "");
  const grupOnbellek = new Map();
  const grubu = (kategori) => {
    let v = grupOnbellek.get(kategori);
    if (v === undefined) grupOnbellek.set(kategori, v = ceyizGrubu(kategori) || "diger");
    return v;
  };
  const eslesen = [], eksik = { fiyat: 0, stok: 0, url: 0, model: 0, barkod: 0 };
  for (const s of k.satirlar) {
    if (g.aktif !== "tumu" && (s[8] === 1) !== (g.aktif === "aktif")) continue;
    if (g.stok !== "tumu" && g.stok !== (s[9] === null ? "bilinmiyor" : s[9] > 0 ? "stoklu" : "stoksuz")) continue;
    if (g.grup !== "tumu" && grubu(s[5]) !== g.grup) continue;
    if (g.ara && !aramaMetni(s[3] + " " + s[2] + " " + s[1] + " " + s[4]).includes(g.ara)) continue;
    eslesen.push(s);
    if (fiyatEksik(s)) eksik.fiyat++;
    if (s[9] === null) eksik.stok++;
    if (!s[10]) eksik.url++;
    if (!s[2]) eksik.model++;
    if (!s[1]) eksik.barkod++;
  }
  eslesen.sort((a, b) => a[3].localeCompare(b[3], "tr") || (a[0] < b[0] ? -1 : 1));
  const cakisan = new Set(k.cakisanBarkodlar || []);
  return {
    bagli: true, kaynak: "Sepette365 XML", veriTarihi: k.degisti ?? null, sonKontrol: d.sonKontrol ?? null,
    bayat: !d.sonKontrol || simdi - d.sonKontrol > SINIR.bayatMs, hata: d.hata ?? null,
    stokTuru: "kaynak-xml", fizikselMagazaStogu: false, stokEtiketi: STOK_ETIKETI, grupKurali: "oneri-onay-bekliyor",
    toplam: eslesen.length, katalogToplam: k.satirlar.length, sayfa: g.sayfa, boyut: g.boyut,
    sayfaSayisi: Math.ceil(eslesen.length / g.boyut), eksik,
    urunler: eslesen.slice((g.sayfa - 1) * g.boyut, g.sayfa * g.boyut).map((s) => ({
      ad: s[3], model: s[2] || null, barkod: s[1] || null, barkodCakisiyor: cakisan.has(s[1]),
      marka: s[4] || null, kategori: s[5] || null, grup: grubu(s[5]),
      fiyatTL: fiyatEksik(s) ? null : s[6] / 100, stok: s[9], aktif: s[8] === 1,
      url: s[10] && !gizli.some((p) => s[10].includes(p)) ? s[10] : null,
    })),
  };
}
