/* Ortak urun arama ve komisyon niyeti: mobil Worker ile masaustu BekoBot AYNI
 * kodu kullanir (panele "export" kaldirilarak aynen gomulur). Saf islevler;
 * urune veya koda ozel kural yoktur. */
export function uaKatla(x) {
  return String(x ?? "").toLocaleLowerCase("tr-TR").replace(/ç/g, "c").replace(/ğ/g, "g")
    .replace(/ı/g, "i").replace(/i̇/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u")
    .replace(/â/g, "a");
}
export function uaNorm(x) { return uaKatla(x).replace(/[^a-z0-9]/g, ""); }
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
  for (const a of [r.model, r.stokKodu, r.barkod, r.hbSku]) { const n = uaNorm(a); if (n) k.add(n); }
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
      if (k.length < 5 || UA_DOLGU.has(k)) continue;
      const tam = dizin.filter((x) => x.alan.includes(k));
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
  /* 2) urun adi: butun anlamli kelimeler adda gecmeli */
  const ad = dolgusuz.filter((x) => x.length >= 3);
  if (ad.length) {
    const aday = dizin.filter((x) => ad.every((e) => x.sozcuk.some((s) => s === e || (e.length >= 4 && s.startsWith(e)))));
    if (aday.length) return { liste: aday.map((x) => x.r), tur: "ad", kodlu: false, anahtar: ad.join(" "), oneriler: [] };
  }
  return { liste: [], tur: "yok", kodlu: false, anahtar: ad.join(" "), oneriler: [] };
}
