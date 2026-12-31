/* Mobil BekoBot: kural tabanli sohbet. Salt okunur; yapay zeka cagrisi yoktur.
 * Girdi: kayitli Trendyol katalogu, koprunun "ek" paketi (HB ilanlari,
 * HB satici oturumu, gunluk satislar) ve panel ozeti. Hesap ve arama masaustu ile ayni modullerdir. */
import { uaKatla, uaNorm, uaUrunAra, uaKomisyonNiyeti, uaRaporSorusu, uaSatisNiyeti, uaModelSatis, uaDonemSec, uaKod, uaKodAnahtari, uaKodSec } from "./urun-arama.js";
import { komisyonHesabi } from "./mobililan.js";

const SAAT = 3600_000;
const AZAMI_URUN = 3;
export const tl = (v) => v == null ? "—" : Number(v).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₺";
const zaman = (z) => {
  const t = Date.parse(z ?? "");
  return Number.isFinite(t) ? new Date(t).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "bilinmiyor";
};
const yasli = (z, saat, simdi) => { const fark = simdi - Date.parse(z ?? ""); return !(fark >= -5 * 60_000 && fark <= saat * SAAT); /* 5 dk saat kaymasi payi */ };
const kaynak = (ad, z, saat, simdi) => ({ ad, zaman: zaman(z), eski: yasli(z, saat, simdi) });
const bugunIst = (simdi) => new Date(simdi + 3 * SAAT).toISOString().slice(0, 10);
const gunEkle = (g, n) => new Date(Date.parse(g + "T00:00:00Z") + n * 24 * SAAT).toISOString().slice(0, 10);
const gunYaz = (g) => g.slice(8, 10) + "." + g.slice(5, 7);

/* HB satistaki ilanlar: stokKodu:oran:fiyat[:kampanya:bitis] */
export function hbHaritasi(ek, anahtar) {
  const m = new Map();
  const A = anahtar ?? uaKodAnahtari(String(ek?.hb?.veri ?? "").split(";").map((p) => p.split(":")[0]));
  for (const p of String(ek?.hb?.veri ?? "").split(";")) {
    const [sku, o, f, k, kb] = p.split(":");
    if (sku) m.set(A(sku), { sku, oran: Number(o) > 0 ? Number(o) : null, fiyat: Number(f) || 0, kampanya: Number(k) || null, kampanyaBit: kb ?? null });
  }
  return m;
}

export function satisSatirlari(ek) {
  const sonuc = { T: [], H: [] };
  for (const bolum of String(ek?.satis?.veri ?? "").split("|")) {
    const k = bolum.slice(0, 1);
    if (!sonuc[k]) continue;
    for (const s of bolum.slice(2).split(";")) {
      if (!s) continue;
      const [gun, ...a] = s.split(",");
      sonuc[k].push({ gun, a: a.map(Number) });
    }
  }
  return sonuc;
}

/* Trendyol: [brut,tutar,siparis,adet,iptalN,iptalTL,iadeN,iadeTL,tedarikN,tedarikTL,komisyon,komisyonYok,tamam,kapanis] */
export function tyDonem(ek, bas, bit, bugun) {
  const harita = new Map(satisSatirlari(ek).T.map((x) => [x.gun, x.a]));
  const s = { brut: 0, tutar: 0, siparis: 0, adet: 0, iptal: 0, iade: 0, tedarik: 0, komisyon: 0, komisyonYok: 0, okunan: 0, gunSayisi: 0, veriGunu: 0 };
  for (let g = bas; g <= bit; g = gunEkle(g, 1)) {
    s.gunSayisi++;
    const a = harita.get(g);
    if (!a) continue;
    s.veriGunu++;
    if (a[12] === 1 && (g >= bugun || a[13] === 1)) s.okunan++;
    s.brut += a[0]; s.tutar += a[1]; s.siparis += a[2]; s.adet += a[3];
    s.iptal += a[4]; s.iade += a[6]; s.tedarik += a[8]; s.komisyon += a[10]; s.komisyonYok += a[11];
  }
  return s;
}

/* Hepsiburada: [brut,tutar,siparis,adet,talepN,talepTL,komisyon,komisyonYok] */
/* Eski köprü en fazla 62 satış günü aktarır. Sınır doluysa daha eski
 * günlerin sıfır olduğunu varsayma; kapsama muhafazakâr alt sınır koy. */
function hbKapsamBas(ek, satirlar) {
  const k = ek?.satis;
  if (!k?.hbBas) return null;
  const tarihler = [...new Set(satirlar.map(x => x.gun))].sort();
  const aktarimBas = tarihler.length >= 62 ? tarihler[0] : k.hbBas;
  return aktarimBas > k.hbBas ? aktarimBas : k.hbBas;
}
export function hbDonem(ek, bas, bit) {
  const satirlar = satisSatirlari(ek).H;
  const k = ek?.satis, kapsamBas = hbKapsamBas(ek, satirlar), a0 = kapsamBas && bas < kapsamBas ? kapsamBas : bas, z0 = k?.hbBit && bit > k.hbBit ? k.hbBit : bit;
  const s = { yok: !k?.hbBas || !k?.hbBit || a0 > z0, a: a0, z: z0, tam: a0 === bas && z0 === bit, brut: 0, tutar: 0, siparis: 0, adet: 0, talep: 0, talepTutar: 0, komisyon: 0, komisyonYok: 0 };
  if (s.yok) return s;
  for (const x of satirlar) {
    if (x.gun < a0 || x.gun > z0) continue;
    const a = x.a;
    s.brut += a[0]; s.tutar += a[1]; s.siparis += a[2]; s.adet += a[3];
    s.talep += a[4]; s.talepTutar += a[5]; s.komisyon += a[6]; s.komisyonYok += a[7];
  }
  s.olculemedi = s.siparis === 0 && !(k.hbOkunma && z0 < hbOkumaGunu(k));
  return s;
}

/* Okuma gununden ONCEKI gunler kapanmistir. Okuma gunu ve sonrasi icin kayit yoklugu 0 satis degildir. */
function hbOkumaGunu(k) {
  const t = Date.parse(k?.hbOkunma ?? "");
  return Number.isNaN(t) ? "" : bugunIst(t);
}

export function donemler(bugun) {
  const hg = (new Date(bugun + "T00:00:00Z").getUTCDay() + 6) % 7;
  return { bugun: ["Bugün", bugun, bugun], hafta: ["Bu hafta", gunEkle(bugun, -hg), bugun],
    ay: ["Bu ay", bugun.slice(0, 8) + "01", bugun], yedi: ["Son 7 gün", gunEkle(bugun, -6), bugun],
    otuz: ["Son 30 gün", gunEkle(bugun, -29), bugun] };
}

export function satisRaporu(ek, bas, bit, ad, simdi) {
  const bugun = bugunIst(simdi), baslik = ad + " (" + gunYaz(bas) + (bas === bit ? "" : "–" + gunYaz(bit)) + ")";
  if (!ek?.satis) return { baslik, satirlar: ["Satış verisi henüz mobile aktarılmadı. Bu, 0 satış demek değildir."], kaynaklar: [] };
  const t = tyDonem(ek, bas, bit, bugun), h = hbDonem(ek, bas, bit), satirlar = [];
  if (!t.veriGunu) satirlar.push("Trendyol: veri yok (0 satış demek değildir).");
  else {
    satirlar.push("Trendyol: " + tl(t.brut) + " brüt · indirim sonrası " + tl(t.tutar) + " · " + t.siparis + " sipariş, " + t.adet + " adet");
    satirlar.push("Trendyol hariç tutulan: iptal " + t.iptal + ", iade " + t.iade + ", tedarik edilemedi " + t.tedarik);
    satirlar.push("Trendyol komisyon (hesaplanan): " + tl(t.komisyon) + (t.komisyonYok ? " · " + t.komisyonYok + " siparişte oran yok, toplama girmedi" : ""));
    if (!t.komisyonYok) satirlar.push("Trendyol komisyon düşülmüş brüt katkı: " + tl(t.tutar - t.komisyon));
    else satirlar.push("Trendyol brüt katkı hesaplanmadı (eksik komisyon oranı).");
    if (t.okunan < t.gunSayisi) satirlar.push("⚠ Trendyol KISMİ: " + t.okunan + "/" + t.gunSayisi + " gün tam; toplam değildir.");
  }
  if (h.yok) satirlar.push("Hepsiburada: veri yok (0 satış demek değildir).");
  else if (h.olculemedi) satirlar.push("Hepsiburada: ölçülen sipariş yok (gün kapanmadan okundu; 0 satış demek değildir)." + (h.tam ? "" : " KISMİ: yalnız " + gunYaz(h.a) + "–" + gunYaz(h.z) + " okundu."));
  else {
    satirlar.push("Hepsiburada: " + tl(h.brut) + " brüt · indirim sonrası " + tl(h.tutar) + " · " + h.siparis + " sipariş, " + h.adet + " adet");
    satirlar.push("Hepsiburada komisyon (API): " + tl(h.komisyon) + (h.komisyonYok ? " · " + h.komisyonYok + " siparişte yok" : "") + (h.talep ? " · dahil, iade/talep açılmış " + h.talep + " (" + tl(h.talepTutar) + ")" : ""));
    if (!h.komisyonYok) satirlar.push("Hepsiburada komisyon düşülmüş brüt katkı: " + tl(h.tutar - h.komisyon) + " (komisyon KDV'si düşülmedi)");
    else satirlar.push("Hepsiburada brüt katkı hesaplanmadı (eksik komisyon).");
    satirlar.push("⚠ Hepsiburada KISMİ: iptaller kaynakta yok" + (h.tam ? "." : "; yalnız " + gunYaz(h.a) + "–" + gunYaz(h.z) + " okundu."));
  }
  satirlar.push("Net kâr değildir: alış maliyeti, kargo ve diğer kesintiler yoktur.");
  return { baslik, satirlar, kaynaklar: [kaynak("Trendyol gün arşivi", ek.satis.tyOkunma, 24, simdi), kaynak("Hepsiburada sipariş arşivi", ek.satis.hbOkunma, 24, simdi)] };
}

/* Ana ekran "Bugün" kartı: satış sekmesi ve gün dökümü ile AYNI arşiv bloğu ve süzgeç.
 * Bugünün kaydı yoksa ya da eksikse null döner; 0 sayılmaz. */
export function bugunKarti(ek, simdi = Date.now()) {
  const gun = bugunIst(simdi), a = satisSatirlari(ek).T.find((x) => x.gun === gun)?.a;
  if (!a || a[12] !== 1) return { gun, var: false };
  return { gun, var: true, brut: a[0], siparis: a[2], adet: a[3], iptalN: a[4], iptal: a[5], iadeN: a[6], iade: a[7],
    tedarikN: a[8], tedarik: a[9], olcum: ek.satis.tyOkunma || null };
}

/* Gun dokumu: veri olmayan gun null (0 satis degil). */
export function gunDokumu(ek, bas, bit, bugun) {
  const s = satisSatirlari(ek), ty = new Map(s.T.map((x) => [x.gun, x.a])), hb = new Map(s.H.map((x) => [x.gun, x.a]));
  const k = ek?.satis, kapsamBas = hbKapsamBas(ek, s.H), sonuc = [];
  for (let g = bit; g >= bas; g = gunEkle(g, -1)) {
    const t = ty.get(g), okundu = kapsamBas && g >= kapsamBas && g <= k.hbBit;
    const kapandi = okundu && g < hbOkumaGunu(k);
    sonuc.push({ gun: gunYaz(g), ty: t ? tl(t[0]) + (t[12] === 1 && (g >= bugun || t[13] === 1) ? "" : " (gün kapanmadı)") : null, hb: okundu && hb.has(g) ? tl(hb.get(g)[0]) : kapandi ? tl(0) : null });
  }
  return sonuc;
}

export const SATIS_AZAMI_GUN = 92;
/* /uygulama/satis parametreleri: donem adi ya da bas+bit (YYYY-AA-GG). */
export function satisIstegi(ek, q, simdi = Date.now()) {
  const d = donemler(bugunIst(simdi)), ad = q.get("donem") ?? "";
  let secim = Object.hasOwn(d, ad) ? d[ad] : null;
  if (!secim) {
    const bas = q.get("bas") ?? "", bit = q.get("bit") ?? "";
    const gecerli = (x) => /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x)) && new Date(x + "T00:00:00Z").toISOString().startsWith(x);
    if (!gecerli(bas) || !gecerli(bit) || bas > bit || bit > bugunIst(simdi)) return { hata: "Geçerli bir tarih aralığı seçin." };
    if (gunEkle(bas, SATIS_AZAMI_GUN - 1) < bit) return { hata: "En fazla " + SATIS_AZAMI_GUN + " gün seçilebilir." };
    secim = ["Seçilen dönem", bas, bit];
  }
  return { ...satisRaporu(ek, secim[1], secim[2], secim[0], simdi), gunler: ek?.satis ? gunDokumu(ek, secim[1], secim[2], bugunIst(simdi)) : [] };
}

/* Masaustu hbOturum() ile ayni kural: 90 dakikadan eski olcum "acik" sayilmaz. */
export function oturumKarti(ek, simdi = Date.now()) {
  const o = ek?.oturum;
  if (!o) return { deger: "bilinmiyor", satirlar: ["Oturum ölçümü mobile henüz aktarılmadı."] };
  const kapali = o.durum === "oturum-kapali";
  const taze = !yasli(o.olcum, 1.5, simdi);
  const deger = !taze ? "bilinmiyor" : kapali ? "kapalı" : o.durum === "erisildi" ? "açık" : "bilinmiyor";
  const satirlar = ["Son ölçüm: " + zaman(o.olcum) + (o.tarayici ? " (" + o.tarayici + ")" : "") + (taze ? "" : " · eski, güncel durum sayılmaz")];
  /* Eski olcum "acik" sayilmaz, ama o an ne okundugu gizlenmez. */
  if (!taze && (kapali || o.durum === "erisildi")) satirlar.push("O ölçümde satıcı oturumu " + (kapali ? "KAPALI" : "açık") + " görülmüştü.");
  if (o.tarayici === "Chrome" && (o.icOlcum || o.icDurum)) {
    const icTaze = !yasli(o.icOlcum, 1.5, simdi);
    const ic = icTaze && o.icDurum === "kapali" ? "KAPALI" : icTaze && o.icDurum === "acik" ? "açık" : "bilinmiyor";
    satirlar.push("Uygulama içi tarayıcı: " + ic + " (" + zaman(o.icOlcum) + ")" + (icTaze ? "" : " · eski veya geçersiz ölçüm"));
  }
  satirlar.push("API'nin çalışması satıcı oturumundan ayrıdır. Bu ekran tarayıcıyı kontrol etmez.");
  return { deger, satirlar };
}

function sistemRaporu({ katalog, ek, ozet, durum }, simdi) {
  const satirlar = [], o = oturumKarti(ek, simdi);
  const c = durum?.hepsiburadaCanli, ty = durum?.trendyol;
  satirlar.push("Trendyol API: " + (ty?.baglanti ?? "bilinmiyor") + " (son kontrol " + zaman(ty?.sonKontrol) + ")" + (yasli(ty?.sonKontrol, 1, simdi) ? " · eski okuma" : ""));
  satirlar.push("Hepsiburada API: " + (c?.baglanti ?? "bilinmiyor") + " (son kontrol " + zaman(c?.sonKontrol) + ")" + (yasli(c?.sonKontrol, 1, simdi) ? " · eski okuma" : ""));
  satirlar.push("HB satıcı oturumu: " + o.deger + ". " + o.satirlar[0]);
  if (durum?.aktifHata != null) satirlar.push("Sunucu aktif hata: " + durum.aktifHata);
  satirlar.push("Trendyol katalog okuması: " + zaman(katalog?.baslangic ?? katalog?.zaman));
  satirlar.push("Mobil veri köprüsü: " + (ozet?.yok ? "veri yok" : zaman(ozet?.guncellemeZamani) + (ozet?.bayat ? " · ⚠ eski" : "")));
  satirlar.push("HB ilan verisi: " + (ek?.hb ? "fiyat " + zaman(ek.hb.okunma) + ", komisyon oranı " + zaman(ek.hb.komisyonOkunma) + (yasli(ek.hb.komisyonOkunma, 24, simdi) ? " · eski" : "") : "aktarılmadı"));
  satirlar.push("Satış arşivi: " + (ek?.satis ? "Trendyol " + zaman(ek.satis.tyOkunma) + ", Hepsiburada " + zaman(ek.satis.hbOkunma) : "aktarılmadı"));
  return { baslik: "Sistem Destek", satirlar, kaynaklar: [] };
}

/* Soruda yazan senaryo fiyati: "8.999 TL", "9 bin", "8999'dan". */
export function soruFiyati(soru) {
  const s = String(soru).toLocaleLowerCase("tr-TR");
  let m = s.match(/(\d+(?:,\d+)?)\s*bin(?![a-zçğıöşü])/);
  if (m) return Number(m[1].replace(",", ".")) * 1000;
  const n = "((?:\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[,.]\\d{1,2})?))";
  const once = "(?<![\\d.,])";
  m = s.match(new RegExp("₺\\s*" + n + "(?![\\d.,])")) || s.match(new RegExp(once + n + "\\s*(?:tl|₺|lira)(?![a-zçğıöşü])")) || s.match(new RegExp(once + n + "\\s*['’](?:ye|ya|e|a|den|dan)\\b"));
  if (!m) return null;
  const raw = m[1];
  const d = Number(raw.includes(",") || /^\d{1,3}(?:\.\d{3})+$/.test(raw) ? raw.replace(/\./g, "").replace(",", ".") : raw);
  return d > 0 ? d : null;
}

/* Trendyol ve HB kodlari tek kurala gore anahtarlanir. */
function kodKurali(katalog, ek) {
  const ty = [...Object.values(katalog?.urun ?? {}), ...Object.values(katalog?.diger ?? {})].map((u) => u.stokKodu);
  return uaKodAnahtari([...ty, ...String(ek?.hb?.veri ?? "").split(";").map((p) => p.split(":")[0])]);
}

function urunListesi(katalog, hb, A, adlar) {
  const cevir = (o, satista) => Object.entries(o ?? {}).map(([barkod, u]) => ({ ...u, barkod, satista }));
  const liste = [...cevir(katalog?.urun, true), ...cevir(katalog?.diger, false)];
  const var_ = new Set(liste.map((x) => A(x.stokKodu)));
  /* Yalniz HB'deki ilanin adi: Sepette365 katalogunda model = stok kodu BIREBIR ise. */
  const ad = new Map((adlar ?? []).filter((r) => r.model).map((r) => [uaKod(r.model), r]));
  for (const [k, v] of hb) {
    if (var_.has(k)) continue;
    const x = ad.get(uaKod(v.sku));
    liste.push({ ad: x?.ad ?? "Hepsiburada ilanı " + v.sku, stokKodu: v.sku, barkod: "", ...(x ? { sepetBarkod: x.barkod } : {}), satista: false, yalnizHb: true });
  }
  return liste;
}

function urunRaporu(soru, { katalog, ek }, arama, simdi) {
  const A = kodKurali(katalog, ek), hbIlan = hbHaritasi(ek, A), senaryo = soruFiyati(soru);
  const sirali = [...arama.liste].sort((a, b) => b.satista - a.satista);
  const katalogZamani = katalog?.baslangic ?? katalog?.zaman;
  if (sirali.length > AZAMI_URUN) {
    return { baslik: sirali.length + " ürün eşleşti. Hangisi?", satirlar: ["İlk 6'sı aşağıda; ya da stok kodu yazın."],
      secenekler: sirali.slice(0, 6).map((x) => ({ ad: String(x.ad ?? "").slice(0, 48) + " · " + (x.stokKodu || x.barkod), soru: (x.stokKodu || x.barkod) + (senaryo ? " " + senaryo + " TL" : "") + " komisyon sonrası" })),
      kaynaklar: [kaynak("Trendyol kataloğu", katalogZamani, 12, simdi)] };
  }
  const satirlar = [], kaynaklar = [kaynak("Trendyol kataloğu (fiyat/komisyon)", katalogZamani, 12, simdi)];
  if (ek?.hb) kaynaklar.push(kaynak("HB ilan fiyatı (API okuması)", ek.hb.okunma, 12, simdi), kaynak("HB komisyon oranı (satıcı paneli)", ek.hb.komisyonOkunma, 24, simdi));
  for (const x of sirali) {
    const kod = x.stokKodu || x.barkod;
    satirlar.push("▸ " + (x.ad ?? kod) + " (" + kod + ")");
    const tyOran = x.komisyon > 0 ? x.komisyon : null;
    const tyFiyat = senaryo ?? (x.satista && x.fiyat > 0 ? x.fiyat : null);
    if (x.yalnizHb) satirlar.push("Trendyol: bu kodla ilan yok.");
    else if (tyFiyat == null) satirlar.push("Trendyol: satışta aktif ilan yok" + (tyOran ? " · komisyon %" + tyOran : "") + ".");
    else if (!tyOran) satirlar.push("Trendyol: fiyat " + tl(tyFiyat) + " · komisyon oranı yok, hesaplanmadı.");
    else { const h = komisyonHesabi(tyFiyat, tyOran); satirlar.push("Trendyol: " + tl(tyFiyat) + " − %" + String(tyOran).replace(".", ",") + " (" + tl(h.komisyon) + ") = " + tl(h.kalan)); }
    const o = hbIlan.get(A(x.stokKodu));
    const hbFiyat = senaryo ?? (o?.fiyat > 0 ? o.fiyat : null);
    if (!ek?.hb) satirlar.push("Hepsiburada: ilan verisi mobile henüz aktarılmadı.");
    else if (!o && !senaryo) satirlar.push("Hepsiburada: bu stok koduyla satışta ilan yok.");
    else if (hbFiyat == null || !o?.oran) satirlar.push("Hepsiburada: " + (hbFiyat == null ? "satışta ilan yok" : "fiyat " + tl(hbFiyat) + " · komisyon oranı yok, hesaplanmadı") + ".");
    else { const h = komisyonHesabi(hbFiyat, o.oran); satirlar.push("Hepsiburada: " + tl(hbFiyat) + " − %" + String(o.oran).replace(".", ",") + " (" + tl(h.komisyon) + ", KDV hariç) = " + tl(h.kalan)); }
    /* Yalniz suren ve ilan fiyatinin altindaki kampanya; komisyon ilan fiyatindan hesaplanir (masaustu ile ayni). */
    if (!senaryo && o?.kampanya && o.kampanya < o.fiyat && o.kampanyaBit >= bugunIst(simdi)) satirlar.push("Hepsiburada kampanya fiyatı: " + tl(o.kampanya) + " (" + gunYaz(o.kampanyaBit) + " sonuna kadar) · yukarıdaki komisyon ilan fiyatından");
  }
  satirlar.push((senaryo ? "Senaryo fiyatı kullanıldı. " : "") + "Komisyon sonrası tutar hesaba yatacak net para değildir: kargo, hizmet bedeli, stopaj, kampanya katkısı ve iadeler veride yok.");
  return { baslik: "Fiyat ve komisyon", satirlar, kaynaklar };
}

/* Model bazli satis: ek.urun blogu "T:kod,gun,adet,brut,coklu;...|H:kod,gun,adet,brut,talep;..." */
export function urunSatirlari(ek) {
  const s = { T: [], H: [] };
  for (const bolum of String(ek?.urun?.veri ?? "").split("|")) {
    const k = bolum.slice(0, 1);
    if (!s[k]) continue;
    for (const x of bolum.slice(2).split(";")) {
      if (!x) continue;
      const [kod, gun, adet, brut, b] = x.split(",");
      s[k].push({ kod, gun, adet: Number(adet), brut: Number(brut), ...(k === "T" ? { coklu: b === "1" } : { talep: (Number(b) & 1) === 1, coklu: (Number(b) & 2) === 2 }) });
    }
  }
  return s;
}

function modelSatisRaporu(soru, veri, liste, simdi) {
  const u = veri.ek?.urun, r = urunSatirlari(veri.ek);
  const kap = (bas, bit) => bas && bit ? { bas: u.bas && u.bas > bas ? u.bas : bas, bit } : null;
  const eksikGun = satisSatirlari(veri.ek).T.filter((x) => x.a[12] !== 1).length;
  const s = uaModelSatis({ soru, urunler: liste, ty: r.T, hb: r.H, bugun: bugunIst(simdi),
    kapsam: { ty: u && kap(u.tyBas, u.tyBit) ? { ...kap(u.tyBas, u.tyBit), not: eksikGun ? eksikGun + " gün eksik okundu" : "" } : null, hb: u ? kap(u.hbBas, u.hbBit) : null } });
  if (!s) return null;
  if (!u) return { baslik: s.baslik, satirlar: ["Model bazlı satış verisi mobile henüz aktarılmadı. Bu, 0 satış demek değildir. Masaüstü BekoBot'ta aynı soru arşivden cevaplanır."], kaynaklar: [] };
  return { ...s, kaynaklar: [kaynak("Trendyol gün arşivi", u.tyOkunma, 24, simdi), kaynak("Hepsiburada sipariş arşivi", u.hbOkunma, 24, simdi)] };
}

/* Sepette365 XML: baglanti, son basarili guncelleme ve dogrulanmis katalog kapsami. */
export function sepetRaporu(x, simdi = Date.now()) {
  const baslik = "Sepette365 XML";
  const an = (v) => typeof v === "number" ? new Date(v).toISOString() : v;
  if (!x) return { baslik, satirlar: ["XML durumu okunamadı; bağlantı bilinmiyor."], kaynaklar: [] };
  const satirlar = ["Bağlantı: " + (!x.bagli ? "doğrulanmadı (katalog henüz alınmadı)" : x.hata ? "son denemede hata" : x.bayat ? "veri eski" : "bağlı"),
    "Son başarılı güncelleme: " + (x.sonKontrol ? zaman(an(x.sonKontrol)) : "yok"), ...(x.degisti ? ["Katalog içeriği son değişim: " + zaman(an(x.degisti))] : [])];
  if (x.hata) satirlar.push("Hata: " + String(x.hata).slice(0, 80));
  const c = x.sayim;
  if (c) satirlar.push("Doğrulanmış katalog kapsamı: " + c.urun + " ürün · kaynak stoklu " + c.kaynakStoklu + " · fiyatı eksik " + c.fiyatsiz + " · pasif " + c.pasif + " · barkodsuz " + c.barkodsuz + " · çakışan barkod " + c.cakisanBarkod);
  else satirlar.push("Doğrulanmış katalog kapsamı: yok.");
  satirlar.push("Stok, XML kaynak stoğudur; fiziksel mağaza stoğu değildir. Sepette365 satışları bu arşivde yoktur.");
  return { baslik, satirlar, kaynaklar: x.sonKontrol ? [{ ad: "Sepette365 XML", zaman: zaman(an(x.sonKontrol)), eski: !!x.bayat }] : [] };
}

const ORNEKLER = ["960310 g komisyon sonrası", "bu ay satış", "hepsiburada oturumu açık mı", "bekleyen onay kaç"];

export async function bekobotCevapla(soru, veri, { simdi = Date.now() } = {}) {
  const metin = String(soru ?? "").trim().slice(0, 200);
  const secim = ORNEKLER.map((x) => ({ ad: x, soru: x }));
  if (uaNorm(metin).length < 2) return { baslik: "Ne öğrenmek istersiniz?", satirlar: [], secenekler: secim, kaynaklar: [] };
  const duz = uaKatla(metin);
  const A = kodKurali(veri.katalog, veri.ek);
  const liste = urunListesi(veri.katalog, hbHaritasi(veri.ek, A), A, veri.sepetUrunler);
  const arama = uaUrunAra(liste, metin);
  const secilen = uaKodSec(arama.liste, metin);
  const niyet = uaKomisyonNiyeti(metin), rapor = uaRaporSorusu(metin);
  const satisSorusu = /satis|ciro|sattik|sattim|siparis|komisyon (toplam|ne kadar odedik)/.test(duz);
  const sistem = /otur|giris|baglanti|\bapi\b|\bxml\b|kopru|senkron|guncel|yenilen|hata|ariza|calism|gelmi|gorunm|sistem|neden|taze|okunm/.test(duz);

  const sepet = /\bxml\b|sepette ?365|sepette365/.test(duz);
  if (sepet) return sepetRaporu(veri.sepet, simdi);
  if (uaSatisNiyeti(metin)) { const s = modelSatisRaporu(metin, veri, liste, simdi); if (s) return s; }
  if (arama.liste.length && (arama.kodlu || (niyet && !rapor))) {
    if (secilen.belirsiz) return { baslik: "Kod belirsiz", satirlar: ["Birden çok farklı kod bu yazıma uyuyor. Kodu birebir yazın; hesap yapılmadı."],
      secenekler: secilen.belirsiz.map((k) => ({ ad: k, soru: k + " komisyon sonrası" })), kaynaklar: [] };
    return urunRaporu(metin, veri, { ...arama, liste: secilen.liste }, simdi);
  }
  // Bir urun komisyon sorusundaki "guncel" sozcugu sistem destegine yonlendirmesin.
  if (niyet && arama.kodlu && !arama.liste.length) {
    return { baslik: "Ürün bulunamadı", satirlar: ["Bu kod katalogda eşleşmedi: " + arama.anahtar + ". Güncel fiyat ve komisyon hesaplanmadı; stok kodunu veya barkodu kontrol edin."],
      secenekler: arama.oneriler.map((r) => ({ ad: String(r.ad ?? "").slice(0, 48) + " · " + (r.stokKodu || r.barkod), soru: (r.stokKodu || r.barkod) + " komisyon sonrası" })), kaynaklar: [] };
  }
  if (sistem) return sistemRaporu(veri, simdi);
  if (satisSorusu) {
    const bugun = bugunIst(simdi), d = donemler(bugun), donem = uaDonemSec(metin, bugun);
    if (donem?.desteksiz) return { baslik: "Satış dönemi", satirlar: ["Bu tarih ifadesi çözümlenemedi. Satışlar ekranından tarih aralığı seçin; bugün olarak hesaplanmadı."], kaynaklar: [] };
    if (donem) {
      if (donem.bas > donem.bit || donem.bas > bugun || gunEkle(donem.bas, SATIS_AZAMI_GUN - 1) < donem.bit) return { baslik: "Satış dönemi", satirlar: ["En fazla " + SATIS_AZAMI_GUN + " günlük geçerli dönem seçin."], kaynaklar: [] };
      return satisRaporu(veri.ek, donem.bas, donem.bit > bugun ? bugun : donem.bit, donem.ad.charAt(0).toLocaleUpperCase("tr-TR") + donem.ad.slice(1), simdi);
    }
    const sec = /30|otuz/.test(duz) ? d.otuz : /\b7\b|yedi/.test(duz) ? d.yedi : /\bay\b/.test(duz) ? d.ay : d.bugun;
    return satisRaporu(veri.ek, sec[1], sec[2], sec[0], simdi);
  }
  if (/onay|gorev|bekleyen/.test(duz)) {
    const o = veri.ozet;
    if (!o || o.yok) return { baslik: "Görev ve onaylar", satirlar: ["Panel özeti mobile henüz gelmedi."], kaynaklar: [] };
    return { baslik: "Görev ve onaylar", satirlar: ["Onay bekleyen: " + (o.onayBekleyen ?? "bilinmiyor"), "Bekleyen görev: " + (o.bekleyenGorev ?? "bilinmiyor"), "Liste Görevler sekmesinde. Buradan onay verilmez."],
      kaynaklar: [{ ad: "Mobil veri köprüsü", zaman: zaman(o.guncellemeZamani), eski: !!o.bayat }] };
  }
  if (niyet || arama.kodlu) {
    return { baslik: "Ürün bulunamadı", satirlar: ["Taranan: " + liste.length + " kayıt (katalog " + zaman(veri.katalog?.baslangic ?? veri.katalog?.zaman) + "). Model, stok kodu veya barkod yazın."],
      secenekler: arama.oneriler.map((r) => ({ ad: String(r.ad ?? "").slice(0, 48) + " · " + (r.stokKodu || r.barkod), soru: (r.stokKodu || r.barkod) + " komisyon sonrası" })), kaynaklar: [] };
  }
  return { baslik: "Bunu mobilde cevaplayamıyorum", satirlar: ["Mobil BekoBot fiyat/komisyon, satış, sistem durumu ve onay sayılarını cevaplar. Serbest sorular için masaüstündeki BekoBot'tan Claude'a sorun."], secenekler: secim, kaynaklar: [] };
}
