/* Ortak urun arama ve komisyon niyeti: mobil Worker ile masaustu BekoBot AYNI
 * kodu kullanir (panele "export" kaldirilarak aynen gomulur). Saf islevler;
 * urune veya koda ozel kural yoktur. */
export function uaKatla(x) {
  return String(x ?? "").toLocaleLowerCase("tr-TR").replace(/ç/g, "c").replace(/ğ/g, "g")
    .replace(/ı/g, "i").replace(/i̇/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u")
    .replace(/â/g, "a");
}
export function uaNorm(x) { return uaKatla(x).replace(/[^a-z0-9]/g, ""); }
/* Kod kimligi: orijinal yazim korunur (yalniz bosluk ve buyuk/kucuk harf farki yok sayilir).
 * Iki FARKLI kod ayni sadelestirilmis hale iniyorsa (AB-123 / AB123) yalniz birebir eslesir. */
export function uaKod(x) { return String(x ?? "").trim().toUpperCase(); }
export function uaKodAnahtari(kodlar) {
  const sahip = new Map();
  for (const x of kodlar || []) {
    const n = uaNorm(x);
    if (n) sahip.set(n, (sahip.get(n) || new Set()).add(uaKod(x)));
  }
  return (x) => { const n = uaNorm(x); return sahip.get(n)?.size > 1 ? uaKod(x) : n; };
}
/* Hesaptan once: soruda birebir yazilan kod onceliklidir; yazilmadiysa ve aday kodlar
 * yalniz noktalama ile ayrisiyorsa belirsizdir, hesap yapilmaz. */
export function uaKodSec(liste, soru) {
  const yazilan = new Set(String(soru ?? "").split(/\s+/).map((t) => uaKod(t.replace(/^[("“]+|[)"”?!,;:.]+$|['’].*$/g, ""))).filter(Boolean));
  const kimlik = (r) => [r.stokKodu, r.hbSku, r.barkod].map(uaKod).filter(Boolean);
  const tam = liste.filter((r) => kimlik(r).some((k) => yazilan.has(k)));
  const gruplar = new Map();
  for (const r of liste) for (const k of kimlik(r)) { const n = uaNorm(k); gruplar.set(n, (gruplar.get(n) || new Set()).add(k)); }
  const cakisan = [...gruplar.values()].filter((s) => s.size > 1);
  if (!cakisan.length) return { liste, belirsiz: null };
  if (tam.length) return { liste: tam, belirsiz: null };
  return { liste: [], belirsiz: [...cakisan[0]] };
}
function uaKelimeler(x) { return uaKatla(x).split(/[^a-z0-9]+/).filter(Boolean); }

/* Soru dolgusu: urun aramasinda dikkate alinmaz (katlanmis bicim). */
const UA_DOLGU = new Set(("komisyon komisyonu komisyonlu komisyonsuz sonra sonrasi kesinti kesintiler hakedis hesap hesaba hesabimiz hesabimiza hesabima "
  + "yatar yatacak yatan yatiyor para parasi elimize elime elimizde kalir kalan kalacak kaliyor gecer gececek kac kaca ne nedir kadar tl lira "
  + "satarsam satarsak satsam satsak satilirsa satilinca satisindan satis fiyat fiyati fiyatli fiyatindan urun urunu urunun urunde model modeli modelin "
  + "kod kodu kodlu barkod barkodu barkodlu stok trendyol hepsiburada hb ve ile icin de da bu su bir mi mu olur olacak net bize bizim bana lutfen "
  + "hesapla goster soyle yaz ver").split(" "));

/* Komisyon / kalan / hakedis / fiyat niyeti. */
export function uaKomisyonNiyeti(soru) {
  const s = uaKatla(soru);
  return /komisyon|hakedis|yatar|yatacak|yatan|yatiyor|elim(iz)?(e|de)\b|\bkalir|\bkalan|\bkalacak|\bkaliyor|satarsa|satsa|satilirsa|gecer|gececek|kesinti|kac (para|tl|lira)|\bfiyat|hesab/.test(s);
}
/* Donem/satis raporu sorusu: urun karti degil, satis arsivi ister. */
export function uaRaporSorusu(soru) {
  return /kac (adet|tane)|sattik|satildi|\bciro|\biade|\bbugun|\bdun\b|bu (hafta|ay|yil)|son \d+ gun|toplam/.test(uaKatla(soru));
}

/* Sorudan fiyat ve yuzde ifadelerini cikarip anlamli kelimeleri verir. */
function uaSorguKelimeleri(soru) {
  const s = uaKatla(soru)
    .replace(/(%|yuzde)\s*\d{1,2}([.,]\d+)?/g, " ")
    .replace(/(₺\s*)?\b(\d{1,3}(\.\d{3})+(,\d{1,2})?|\d+(,\d{1,2})?)\s*(tl\b|₺|lira\b|bin\b( tl\b)?|['’](ye|ya|e|a)\b)/g, " ")
    .replace(/₺\s*\d[\d.,]*/g, " ")
    .replace(/['’][a-z]+/g, " ");
  return s.split(/[^a-z0-9]+/).filter(Boolean);
}
/* Bir kaydin aranabilir kodlari: model, stok kodu, barkod ve addaki rakamli
 * parcalar ("BM 4144" -> bm4144, "960310 G" -> 960310g ve 960310). */
function uaKodlar(r) {
  const k = new Set();
  for (const a of [r.model, r.stokKodu, r.barkod, r.hbSku, r.sepetBarkod]) { const n = uaNorm(a); if (n) k.add(n); }
  for (const metin of [r.ad, r.model]) {
    const w = uaKelimeler(metin);
    for (let i = 0; i < w.length; i++) {
      if (!/\d/.test(w[i])) continue;
      if (w[i].length >= 4) k.add(w[i]);
      if (w[i - 1] && /^[a-z]{1,6}$/.test(w[i - 1])) k.add(w[i - 1] + w[i]);
      if (w[i + 1] && /^[a-z]{1,3}$/.test(w[i + 1])) k.add(w[i] + w[i + 1]);
      if (w[i - 1] && w[i + 1] && /^[a-z]{1,6}$/.test(w[i - 1]) && /^[a-z]{1,3}$/.test(w[i + 1])) k.add(w[i - 1] + w[i] + w[i + 1]);
    }
  }
  return k;
}
/* Kayit dizini bir kez hesaplanir (satirlar degismez). */
const UA_ONBELLEK = new WeakMap();
function uaDizinle(r) {
  let d = UA_ONBELLEK.get(r);
  if (!d) {
    d = { r, kodlar: uaKodlar(r), alan: [r.barkod, r.stokKodu, r.model, r.hbSku].map(uaNorm), sozcuk: uaKelimeler([r.ad, r.model, r.marka, r.kategori].join(" ")) };
    UA_ONBELLEK.set(r, d);
  }
  return d;
}
/* liste: [{ad, model, stokKodu, barkod, hbSku, marka, kategori}] — TUM katalog.
 * Donus: {liste, tur: "kod"|"ad"|"yok", kodlu, anahtar, oneriler} */
export function uaUrunAra(liste, soru) {
  const w = uaSorguKelimeleri(soru);
  const dolgusuz = w.filter((x) => !UA_DOLGU.has(x));
  const dizin = (liste || []).map(uaDizinle);
  const daralt = (aday, kullanilan) => {
    let h = aday;
    for (const e of dolgusuz.filter((x) => !kullanilan.includes(x))) {
      const d = h.filter((x) => x.sozcuk.some((s) => s === e || (e.length >= 4 && s.startsWith(e))));
      if (d.length) h = d;
    }
    return h;
  };
  /* 1) kod: once uzun parcalar ("960310 g"), sonra tek kelime */
  /* 1a) alanin tamami yazilmis: model/stok kodu/barkod birebir (rakamsiz kodlar dahil) */
  for (let n = Math.min(8, w.length); n >= 1; n--) {
    for (let i = 0; i + n <= w.length; i++) {
      const parca = w.slice(i, i + n), k = parca.join("");
      if (UA_DOLGU.has(k) || k === "bilinmiyor") continue;
      // Kisa harfli SKU/model sadece yapisal alanda birebir eslesir; rapor kelimeleri kod degildir.
      const kisa = k.length < 5;
      if (kisa && (!/^[a-z]{2,4}$/.test(k) || parca.some((t) => UA_DOLGU.has(t) || /^(son|ay|gun|yil|dun|adet|tane|ciro|iade|satis|hafta|mart|ocak|ekim|beko)$/.test(t)))) continue;
      let tam = dizin.filter((x) => x.alan.includes(k));
      /* Yalniz "model" alani tuttuysa ayni modeli adinda tasiyan urunler de gelir (tekil urun / set). */
      if (!kisa && tam.length && !tam.some((x) => [x.r.barkod, x.r.stokKodu, x.r.hbSku].some((a) => uaNorm(a) === k))) {
        tam = dizin.filter((x) => tam.includes(x) || x.kodlar.has(k));
        tam.sort((a, b) => /\bset/.test(uaKatla(a.r.ad)) - /\bset/.test(uaKatla(b.r.ad)));
      }
      if (tam.length) return { liste: daralt(tam, parca).map((x) => x.r), tur: "kod", kodlu: true, anahtar: k, oneriler: [] };
    }
  }
  let kodlu = null;
  /* 1b) kodun bir parcasi (model/addaki rakamli kod) */
  for (let n = 3; n >= 1; n--) {
    for (let i = 0; i + n <= w.length; i++) {
      const parca = w.slice(i, i + n), k = parca.join("");
      if (!/\d/.test(k) || k.length < 3 || (n > 1 && UA_DOLGU.has(parca[0])) || (n > 1 && UA_DOLGU.has(parca[n - 1]))) continue;
      if (/^\d+$/.test(k) && (k.length < 4 || /^20[2-3]\d$/.test(k))) continue;
      const tamAlan = dizin.filter((x) => x.alan.includes(k));
      const aday = tamAlan.length ? tamAlan : dizin.filter((x) => x.kodlar.has(k));
      if (aday.length) return { liste: daralt(aday, parca).map((x) => x.r), tur: "kod", kodlu: true, anahtar: k, oneriler: [] };
      /* "bm4144" yazildi, katalogda yalniz "4144" + ayri on ek olabilir: sahte eslesme yapma */
      const rakamlar = k.match(/\d{3,}/g) || [];
      if (!kodlu && rakamlar.some((d) => !/^20[2-3]\d$/.test(d)) && !["son", "gun", "yil", "ay"].some((x) => parca.includes(x))) kodlu = k;
    }
  }
  if (kodlu) {
    const rakam = (kodlu.match(/\d{3,}/) || [""])[0];
    const oneriler = rakam ? dizin.filter((x) => [...x.kodlar].some((c) => c.includes(rakam) || (rakam.length >= 5 && c.startsWith(rakam.slice(0, -1))))).slice(0, 5).map((x) => x.r) : [];
    return { liste: [], tur: "yok", kodlu: true, anahtar: kodlu, oneriler };
  }
  /* Acikca istenen kisa harfli kod bulunamadiysa genel satis raporuna dusme. */
  const acikKod = uaKatla(soru).match(/\b(?:stok\s+kodu|urun\s+kodu|model\s+kodu|barkod(?:u)?)\s*[:#]?\s*([a-z0-9][a-z0-9_.-]{1,39})\b/);
  const acikAnahtar = uaNorm(acikKod?.[1]);
  if (acikAnahtar && !UA_DOLGU.has(acikAnahtar) && !/^(satis|adedi|adet|ciro|nedir|bilinmiyor|var|yok)$/.test(acikAnahtar)) {
    return { liste: [], tur: "yok", kodlu: true, anahtar: acikAnahtar, oneriler: [] };
  }
  /* 2) urun adi: butun anlamli kelimeler adda gecmeli */
  const ad = dolgusuz.filter((x) => x.length >= 3);
  if (ad.length) {
    const aday = dizin.filter((x) => ad.every((e) => x.sozcuk.some((s) => s === e || (e.length >= 4 && s.startsWith(e)))));
    if (aday.length) return { liste: aday.map((x) => x.r), tur: "ad", kodlu: false, anahtar: ad.join(" "), oneriler: [] };
  }
  return { liste: [], tur: "yok", kodlu: false, anahtar: ad.join(" "), oneriler: [] };
}

/* ---------- Model bazli satis (adet/ciro): komisyon/fiyat niyetinden AYRI ---------- */
export function uaSatisNiyeti(soru) {
  const s = uaKatla(soru);
  if (/komisyon|hakedis|fiyat|yatar|yatacak|yatan|yatiyor|elim(iz)?(e|de)\b|\bkalir|\bkalan|\bkalacak|\bkaliyor|satarsa|satsa|satilirsa|satinca|gecer|kesinti/.test(s)) return false;
  if (/stok/.test(s) && !/satti|satil|ciro/.test(s)) return false;
  return /satti|satil(di|an|mis)|\bsatis(imiz|i|lari|larimiz)?\b|kac (adet|tane)|\bciro/.test(s);
}
const UA_AYLAR = ["ocak", "subat", "mart", "nisan", "mayis", "haziran", "temmuz", "agustos", "eylul", "ekim", "kasim", "aralik"];
const uaGun = (g, n) => new Date(Date.parse(g + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const uaYaz = (g) => g.slice(8, 10) + "." + g.slice(5, 7);
/* null: donem soylenmedi (tum arsiv). desteksiz: tarih var ama secilemiyor. */
export function uaDonemSec(soru, bugun) {
  const s = uaKatla(soru), ay = bugun.slice(0, 8) + "01", hafta = uaGun(bugun, -((new Date(bugun + "T00:00:00Z").getUTCDay() + 6) % 7));
  const d = (ad, bas, bit) => ({ ad, bas, bit });
  const tarihler = [...s.matchAll(/\b(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?\b/g)];
  if (tarihler.length) {
    if (tarihler.length !== 1) return { desteksiz: true };
    const [, gun, ayNo, yil] = tarihler[0];
    let g = (yil || bugun.slice(0, 4)) + "-" + ayNo.padStart(2, "0") + "-" + gun.padStart(2, "0");
    if (!yil && g > bugun) g = (Number(bugun.slice(0, 4)) - 1) + g.slice(4);
    const t = Date.parse(g + "T00:00:00Z");
    if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== g || g > bugun) return { desteksiz: true };
    return d(gun.padStart(2, "0") + "." + ayNo.padStart(2, "0") + "." + g.slice(0, 4), g, g);
  }
  if (/gecen yil|yilbasi|\b20\d\d\b/.test(s)) return { desteksiz: true };
  const n = s.match(/son (\d{1,3}) gun/);
  if (n) return d("son " + n[1] + " gün", uaGun(bugun, 1 - Number(n[1])), bugun);
  if (/\bbugun/.test(s)) return d("bugün", bugun, bugun);
  if (/\bdun\b|\bdunku/.test(s)) return d("dün", uaGun(bugun, -1), uaGun(bugun, -1));
  if (/gecen hafta/.test(s)) return d("geçen hafta", uaGun(hafta, -7), uaGun(hafta, -1));
  if (/hafta/.test(s)) return d("bu hafta", hafta, bugun);
  if (/gecen ay/.test(s)) { const son = uaGun(ay, -1); return d("geçen ay", son.slice(0, 8) + "01", son); }
  if (/bu ay\b|aylik/.test(s)) return d("bu ay", ay, bugun);
  if (/bu yil/.test(s)) return d("bu yıl", bugun.slice(0, 4) + "-01-01", bugun);
  const i = UA_AYLAR.findIndex((a) => new RegExp("\\b" + a + "(['’]?(ta|te|da|de))?( ayi\\w*)?\\b").test(s));
  if (i >= 0) {
    const yil = Number(bugun.slice(0, 4)) - (i + 1 > Number(bugun.slice(5, 7)) ? 1 : 0), m = String(i + 1).padStart(2, "0");
    return d(UA_AYLAR[i] + " " + yil, yil + "-" + m + "-01", uaGun(new Date(Date.UTC(yil, i + 1, 1)).toISOString().slice(0, 10), -1));
  }
  return null;
}
const uaTL = (v) => Number(v).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₺";
/* urunler: katalog. ty: [{gun,kod,ad,adet,brut,haric,coklu}] hb: [{gun,kod,adet,brut,talep}]
 * kapsam: {ty:{bas,bit,not}|null, hb:{bas,bit}|null}. Soruda urun kodu yoksa null doner.
 * Kayit bulunamamasi HICBIR ZAMAN 0 satis olarak yazilmaz. */
/* HB arsiv satiri -> kalem satirlari. Kalem ayrintisi yoksa yalniz adet=1 siparis tek urune
 * yazilir; cok adetli eski satir tahmin edilmez (coklu). */
export function uaHbKalemleri(r) {
  if (Array.isArray(r.kalemler) && r.kalemler.length) return r.kalemler.map((k) => ({ gun: r.gun, kod: String(k.kod || ""), adet: Number(k.adet) || 0, brut: Number(k.brut) || 0, talep: !!k.talep, coklu: false }));
  return [{ gun: r.gun, kod: String(r.kod || ""), adet: Number(r.adet) || 0, brut: (Number(r.indirimli) || 0) + (Number(r.indirim) || 0), talep: !!r.talep, coklu: Number(r.adet) !== 1 }];
}
export function uaModelSatis({ soru, urunler, ty, hb, kapsam, bugun }) {
  const kayitUrun = new Map();
  for (const r of ty || []) if (r.ad || r.kod) kayitUrun.set("ty|" + r.ad + "|" + r.kod, { ad: r.ad || "", barkod: r.kod, kayit: true });
  for (const r of hb || []) if (r.kod) kayitUrun.set("hb|" + r.kod, { ad: "", stokKodu: r.kod, kayit: true });
  const hepsi = [...(urunler || []), ...kayitUrun.values()];
  /* Satis ve donem sozcukleri urun koduna karismasin ("... satis adedi"). */
  const sorgu = uaKatla(soru).replace(/\b\d{1,2}[./]\d{1,2}(?:[./]\d{4})?\b/g, " ").replace(/son \d+ gun|\b(satis\w*|satti\w*|satil\w*|adet\w*|adedi|ciro\w*|kac|tane|toplam\w*|bugun\w*|dun|dunku|gecen|hafta\w*|aylik|ay|yil|gun|ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik)\b/g, " ");
  const arama = uaUrunAra(hepsi, sorgu);
  if (!arama.kodlu) return null;
  const kod = String(arama.anahtar).toLocaleUpperCase("tr-TR"), donem = uaDonemSec(soru, bugun);
  if (donem && donem.desteksiz) return { baslik: "Satış: " + kod, satirlar: ["Bu tarih ifadesi model sorgusunda seçilemiyor. “bugün”, “dün”, “bu hafta”, “bu ay”, “geçen ay”, “son 30 gün” ya da ay adı yazın; dönem yazmazsanız tüm arşiv taranır."] };
  if (!arama.liste.length) return { baslik: "Ürün bulunamadı: " + kod, satirlar: ["Katalogda ve satış arşivinde bu kod yok. Bu, 0 satış demek değildir. Stok kodu veya barkod deneyin."] };
  const secim = uaKodSec(arama.liste, soru);
  if (secim.belirsiz) return { baslik: "Kod belirsiz: " + kod, satirlar: ["Birden çok farklı kod bu yazıma uyuyor: " + secim.belirsiz.join(", ") + ". Kodu birebir yazın; hesap yapılmadı."] };
  const A = uaKodAnahtari(hepsi.flatMap((x) => [x.stokKodu, x.hbSku, x.barkod]));
  /* Tam stok kodu/barkod yazildiysa yalniz o urun; model yazildiysa o modeli tasiyan TUM urunler ayri ayri. */
  let tam = hepsi.filter((x) => [x.barkod, x.stokKodu, x.hbSku].some((a) => uaNorm(a) === arama.anahtar));
  if (tam.length) tam = uaKodSec(tam, soru).liste;
  const adaylar = tam.length ? tam : hepsi.filter((x) => uaKodlar(x).has(arama.anahtar));
  const gruplar = [];
  for (const x of adaylar.length ? adaylar : arama.liste) {
    const g = { K: new Set(), adlar: new Set(), urun: x.kayit || x.yalnizHb ? [] : [x], kayitAd: x.ad || "", kod: x.stokKodu || x.barkod };
    /* Yapısal kimlik alanlarında uzunluk şartı yok: kısa gerçek SKU da arşivde eşleşir. */
    for (const a of [x.barkod, x.stokKodu, x.hbSku]) if (uaNorm(a) && uaNorm(a) !== "bilinmiyor") g.K.add(A(a));
    for (const m of String(x.ad ?? "").match(/\b\d{8,13}\b/g) || []) g.K.add(A(m));
    if (x.kayit && x.ad) g.adlar.add(x.ad);
    for (let i = gruplar.length - 1; i >= 0; i--) {
      const o = gruplar[i];
      if (![...o.K].some((k) => g.K.has(k)) && ![...o.adlar].some((a) => g.adlar.has(a))) continue;
      o.K.forEach((k) => g.K.add(k)); o.adlar.forEach((a) => g.adlar.add(a)); g.urun = o.urun.concat(g.urun);
      g.kayitAd = g.kayitAd || o.kayitAd; gruplar.splice(i, 1);
    }
    gruplar.push(g);
  }
  if (gruplar.length > 4) return { baslik: gruplar.length + " ürün eşleşti. Hangisi?", satirlar: ["Stok kodu ya da barkodu tam yazın."],
    secenekler: gruplar.slice(0, 6).map((g) => ({ ad: String(g.urun[0]?.ad || g.kayitAd || g.kod).slice(0, 48), soru: (g.urun[0]?.stokKodu || g.kod) + " kaç adet sattık" })) };
  gruplar.sort((a, b) => String(a.urun[0]?.ad || a.kayitAd).localeCompare(String(b.urun[0]?.ad || b.kayitAd), "tr"));
  const icinde = (r) => !donem || (r.gun >= donem.bas && r.gun <= donem.bit);
  const satirlar = [];
  const kanal = (g, ad, rows, kap) => {
    if (!kap || !kap.bas) return satirlar.push(ad + ": satış arşivi yok. Bu, 0 satış demek değildir.");
    const uyar = (r) => g.K.has(A(r.kod)) || (!!r.ad && (g.adlar.has(r.ad) || (String(r.ad).match(/\b\d{8,13}\b/g) || []).some((m) => g.K.has(m))));
    const l = (rows || []).filter((r) => icinde(r) && uyar(r)), say = l.filter((r) => !r.haric && !r.coklu);
    const top = (f) => say.reduce((t, r) => t + (Number(r[f]) || 0), 0);
    if (say.length) satirlar.push(ad + ": " + top("adet") + " adet · " + uaTL(top("brut")) + " brüt ciro");
    else satirlar.push(ad + ": sayılabilen satış kaydı bulunamadı. Bu, 0 satış demek değildir.");
    const haric = l.filter((r) => r.haric).reduce((t, r) => t + (Number(r.adet) || 0), 0), coklu = l.filter((r) => r.coklu && !r.haric).length;
    const talep = say.filter((r) => r.talep).length;
    if (haric) satirlar.push(ad + " hariç tutulan (iptal/iade/tedarik edilemedi): " + haric + " adet");
    if (coklu) satirlar.push("⚠ " + ad + ": " + coklu + " çok kalemli sipariş modele ayrıştırılamadı, sayılmadı.");
    if (talep) satirlar.push("⚠ " + ad + ": sayılan kayıtların " + talep + " tanesinde iade/talep açılmış.");
  };
  if (gruplar.length > 1) satirlar.push(gruplar.length + " ayrı ürün eşleşti; her biri ayrı sayıldı.");
  for (const g of gruplar) {
    satirlar.push("▸ " + (g.urun[0]?.ad || g.kayitAd || "Katalog adı yok") + " (" + String(g.urun[0]?.stokKodu || g.kod).trim() + ")");
    kanal(g, "Trendyol", ty, kapsam.ty); kanal(g, "Hepsiburada", hb, kapsam.hb);
  }
  const kap = (ad, k) => k && k.bas ? ad + " " + uaYaz(k.bas) + "–" + uaYaz(k.bit) + (k.not ? " (" + k.not + ")" : "") : ad + " yok";
  satirlar.push("Arşiv kapsamı: " + kap("Trendyol", kapsam.ty) + " · " + kap("Hepsiburada", kapsam.hb) + ". Daha eski satışlar arşivde yok; iki kanal toplanmadı.");
  if (donem && [kapsam.ty, kapsam.hb].some((k) => k && k.bas && (donem.bas < k.bas || donem.bit > k.bit))) satirlar.push("⚠ KISMİ: seçilen dönem arşiv kapsamını aşıyor.");
  const ayrilamayan = (hb || []).filter((r) => r.coklu && icinde(r)).length;
  if (ayrilamayan) satirlar.push("⚠ Hepsiburada: kalem ayrıntısı olmayan " + ayrilamayan + " çok adetli sipariş hiçbir modele yazılmadı.");
  satirlar.push("Hepsiburada’da paketlenmeden iptal edilen siparişler kaynakta görünmez. Brüt ciro net kâr değildir.");
  return { baslik: "Satış: " + kod + " · " + (donem ? donem.ad + " (" + uaYaz(donem.bas) + (donem.bas === donem.bit ? "" : "–" + uaYaz(donem.bit)) + ")" : "tüm arşiv"), satirlar };
}
