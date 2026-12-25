/* Mobil BekoBot: kural tabanli sohbet. Salt okunur; yapay zeka cagrisi yoktur.
 * Girdi: kayitli Trendyol katalogu, koprunun "ek" paketi (HB komisyon orani,
 * HB satici oturumu, gunluk satislar), panel ozeti ve istege bagli HB canli
 * fiyat okuyucu. Hesap ve arama masaustu ile ayni modullerdir. */
import { uaKatla, uaNorm, uaUrunAra, uaKomisyonNiyeti, uaRaporSorusu } from "./urun-arama.js";
import { komisyonHesabi } from "./mobililan.js";

const SAAT = 3600_000;
const AZAMI_URUN = 3;
export const tl = (v) => v == null ? "—" : Number(v).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₺";
const zaman = (z) => {
  const t = Date.parse(z ?? "");
  return Number.isFinite(t) ? new Date(t).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "bilinmiyor";
};
const yasli = (z, saat, simdi) => !(simdi - Date.parse(z ?? "") <= saat * SAAT);
const kaynak = (ad, z, saat, simdi) => ({ ad, zaman: zaman(z), eski: yasli(z, saat, simdi) });
const bugunIst = (simdi) => new Date(simdi + 3 * SAAT).toISOString().slice(0, 10);
const gunEkle = (g, n) => new Date(Date.parse(g + "T00:00:00Z") + n * 24 * SAAT).toISOString().slice(0, 10);
const gunYaz = (g) => g.slice(8, 10) + "." + g.slice(5, 7);

export function oranHaritasi(ek) {
  const m = new Map();
  for (const p of String(ek?.oran?.veri ?? "").split(";")) {
    const [sku, o] = p.split(":");
    if (sku && Number(o) > 0) m.set(uaNorm(sku), { sku, oran: Number(o) });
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
export function hbDonem(ek, bas, bit) {
  const k = ek?.satis, a0 = k?.hbBas && bas < k.hbBas ? k.hbBas : bas, z0 = k?.hbBit && bit > k.hbBit ? k.hbBit : bit;
  const s = { yok: !k?.hbBas || a0 > z0, a: a0, z: z0, tam: a0 === bas && z0 === bit, brut: 0, tutar: 0, siparis: 0, adet: 0, talep: 0, talepTutar: 0, komisyon: 0, komisyonYok: 0 };
  if (s.yok) return s;
  for (const x of satisSatirlari(ek).H) {
    if (x.gun < a0 || x.gun > z0) continue;
    const a = x.a;
    s.brut += a[0]; s.tutar += a[1]; s.siparis += a[2]; s.adet += a[3];
    s.talep += a[4]; s.talepTutar += a[5]; s.komisyon += a[6]; s.komisyonYok += a[7];
  }
  return s;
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
    if (t.okunan < t.gunSayisi) satirlar.push("⚠ Trendyol KISMİ: " + t.okunan + "/" + t.gunSayisi + " gün tam; toplam değildir.");
  }
  if (h.yok) satirlar.push("Hepsiburada: veri yok (0 satış demek değildir).");
  else {
    satirlar.push("Hepsiburada: " + tl(h.brut) + " brüt · indirim sonrası " + tl(h.tutar) + " · " + h.siparis + " sipariş, " + h.adet + " adet");
    satirlar.push("Hepsiburada komisyon (API): " + tl(h.komisyon) + (h.komisyonYok ? " · " + h.komisyonYok + " siparişte yok" : "") + (h.talep ? " · dahil, iade/talep açılmış " + h.talep + " (" + tl(h.talepTutar) + ")" : ""));
    satirlar.push("⚠ Hepsiburada KISMİ: iptaller kaynakta yok" + (h.tam ? "." : "; yalnız " + gunYaz(h.a) + "–" + gunYaz(h.z) + " okundu."));
  }
  satirlar.push("Net kâr değildir: alış maliyeti, kargo ve diğer kesintiler yoktur.");
  return { baslik, satirlar, kaynaklar: [kaynak("Trendyol gün arşivi", ek.satis.tyOkunma, 24, simdi), kaynak("Hepsiburada sipariş arşivi", ek.satis.hbOkunma, 24, simdi)] };
}

/* Masaustu hbOturum() ile ayni kural: 90 dakikadan eski olcum "acik" sayilmaz. */
export function oturumKarti(ek, simdi = Date.now()) {
  const o = ek?.oturum;
  if (!o) return { deger: "bilinmiyor", satirlar: ["Oturum ölçümü mobile henüz aktarılmadı."] };
  const kapali = /oturum-kapali|erisilemedi/.test(o.durum);
  const taze = !yasli(o.olcum, 1.5, simdi);
  const deger = kapali ? "kapalı" : o.durum === "erisildi" && taze ? "açık" : "bilinmiyor";
  const satirlar = ["Son ölçüm: " + zaman(o.olcum) + (o.tarayici ? " (" + o.tarayici + ")" : "") + (taze ? "" : " · eski, güncel durum sayılmaz")];
  if (o.tarayici === "Chrome" && o.icDurum) satirlar.push("Uygulama içi tarayıcı: " + (o.icDurum === "kapali" ? "KAPALI" : "açık") + " (" + zaman(o.icOlcum) + ")");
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
  satirlar.push("HB komisyon oranı: " + (ek?.oran ? "ölçüm " + zaman(ek.oran.okunma) + (yasli(ek.oran.okunma, 24, simdi) ? " · eski" : "") : "aktarılmadı"));
  satirlar.push("Satış arşivi: " + (ek?.satis ? "Trendyol " + zaman(ek.satis.tyOkunma) + ", Hepsiburada " + zaman(ek.satis.hbOkunma) : "aktarılmadı"));
  return { baslik: "Sistem Destek", satirlar, kaynaklar: [] };
}

/* Soruda yazan senaryo fiyati: "8.999 TL", "9 bin", "8999'dan". */
export function soruFiyati(soru) {
  const s = String(soru).toLocaleLowerCase("tr-TR");
  let m = s.match(/(\d+(?:,\d+)?)\s*bin(?![a-zçğıöşü])/);
  if (m) return Number(m[1].replace(",", ".")) * 1000;
  const n = "(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:,\\d{1,2})?)";
  m = s.match(new RegExp("₺\\s*" + n)) || s.match(new RegExp(n + "\\s*(?:tl|₺|lira)(?![a-zçğıöşü])")) || s.match(new RegExp(n + "\\s*['’](?:ye|ya|e|a|den|dan)\\b"));
  if (!m) return null;
  const d = Number(m[1].replace(/\./g, "").replace(",", "."));
  return d > 0 ? d : null;
}

function urunListesi(katalog, oranlar) {
  const cevir = (o, satista) => Object.entries(o ?? {}).map(([barkod, u]) => ({ ...u, barkod, satista }));
  const liste = [...cevir(katalog?.urun, true), ...cevir(katalog?.diger, false)];
  const var_ = new Set(liste.map((x) => uaNorm(x.stokKodu)));
  for (const [k, v] of oranlar) {
    if (!var_.has(k)) liste.push({ ad: "Hepsiburada ilanı " + v.sku, stokKodu: v.sku, barkod: "", satista: false, yalnizHb: true });
  }
  return liste;
}

async function urunRaporu(soru, { katalog, ek, hbOku }, arama, simdi) {
  const oranlar = oranHaritasi(ek), senaryo = soruFiyati(soru);
  const sirali = [...arama.liste].sort((a, b) => b.satista - a.satista);
  const katalogZamani = katalog?.baslangic ?? katalog?.zaman;
  if (sirali.length > AZAMI_URUN) {
    return { baslik: sirali.length + " ürün eşleşti. Hangisi?", satirlar: ["İlk 6'sı aşağıda; ya da stok kodu yazın."],
      secenekler: sirali.slice(0, 6).map((x) => ({ ad: String(x.ad ?? "").slice(0, 48) + " · " + (x.stokKodu || x.barkod), soru: (x.stokKodu || x.barkod) + (senaryo ? " " + senaryo + " TL" : "") + " komisyon sonrası" })),
      kaynaklar: [kaynak("Trendyol kataloğu", katalogZamani, 12, simdi)] };
  }
  const satirlar = [], kaynaklar = [kaynak("Trendyol kataloğu (fiyat/komisyon)", katalogZamani, 12, simdi)];
  if (ek?.oran) kaynaklar.push(kaynak("HB satıcı paneli (komisyon oranı)", ek.oran.okunma, 24, simdi));
  for (const x of sirali) {
    const kod = x.stokKodu || x.barkod;
    satirlar.push("▸ " + (x.ad ?? kod) + " (" + kod + ")");
    const tyOran = x.komisyon > 0 ? x.komisyon : null;
    const tyFiyat = senaryo ?? (x.satista && x.fiyat > 0 ? x.fiyat : null);
    if (x.yalnizHb) satirlar.push("Trendyol: bu kodla ilan yok.");
    else if (tyFiyat == null) satirlar.push("Trendyol: satışta aktif ilan yok" + (tyOran ? " · komisyon %" + tyOran : "") + ".");
    else if (!tyOran) satirlar.push("Trendyol: fiyat " + tl(tyFiyat) + " · komisyon oranı yok, hesaplanmadı.");
    else { const h = komisyonHesabi(tyFiyat, tyOran); satirlar.push("Trendyol: " + tl(tyFiyat) + " − %" + String(tyOran).replace(".", ",") + " (" + tl(h.komisyon) + ") = " + tl(h.kalan)); }
    const o = oranlar.get(uaNorm(x.stokKodu));
    let canli = null;
    if (x.stokKodu && hbOku) canli = await hbOku(String(x.stokKodu).trim());
    if (canli?.okunma && !kaynaklar.some((k) => k.ad.startsWith("HB API"))) kaynaklar.push(kaynak("HB API (fiyat, canlı)", canli.okunma, 1, simdi));
    const hbFiyat = senaryo ?? (canli?.satista && canli.fiyat > 0 ? canli.fiyat : null);
    if (canli?.hata) satirlar.push("Hepsiburada: fiyat şu an okunamadı" + (o ? " · son oran %" + o.oran : "") + ".");
    else if (canli?.yok && !o) satirlar.push("Hepsiburada: bu stok koduyla ilan bulunamadı.");
    else if (hbFiyat == null) satirlar.push("Hepsiburada: satışta aktif ilan yok" + (o ? " · komisyon %" + o.oran : "") + ".");
    else if (!o) satirlar.push("Hepsiburada: fiyat " + tl(hbFiyat) + " · komisyon oranı yok, hesaplanmadı.");
    else { const h = komisyonHesabi(hbFiyat, o.oran); satirlar.push("Hepsiburada: " + tl(hbFiyat) + " − %" + String(o.oran).replace(".", ",") + " (" + tl(h.komisyon) + ", KDV hariç) = " + tl(h.kalan)); }
    if (!senaryo && canli?.kampanya > 0) satirlar.push("Hepsiburada kampanya fiyatı: " + tl(canli.kampanya) + (canli.kampanyaBit ? " (" + gunYaz(canli.kampanyaBit) + "'e kadar)" : ""));
  }
  satirlar.push((senaryo ? "Senaryo fiyatı kullanıldı. " : "") + "Komisyon sonrası tutar hesaba yatacak net para değildir: kargo, hizmet bedeli, stopaj, kampanya katkısı ve iadeler veride yok.");
  return { baslik: "Fiyat ve komisyon", satirlar, kaynaklar };
}

const ORNEKLER = ["960310 g komisyon sonrası", "bu ay satış", "hepsiburada oturumu açık mı", "bekleyen onay kaç"];

export async function bekobotCevapla(soru, veri, { simdi = Date.now() } = {}) {
  const metin = String(soru ?? "").trim().slice(0, 200);
  const secim = ORNEKLER.map((x) => ({ ad: x, soru: x }));
  if (uaNorm(metin).length < 2) return { baslik: "Ne öğrenmek istersiniz?", satirlar: [], secenekler: secim, kaynaklar: [] };
  const duz = uaKatla(metin);
  const liste = urunListesi(veri.katalog, oranHaritasi(veri.ek));
  const arama = uaUrunAra(liste, metin);
  const niyet = uaKomisyonNiyeti(metin), rapor = uaRaporSorusu(metin);
  const satisSorusu = /satis|ciro|sattik|sattim|siparis|komisyon (toplam|ne kadar odedik)/.test(duz);
  const sistem = /otur|giris|baglanti|\bapi\b|\bxml\b|kopru|senkron|guncel|yenilen|hata|ariza|calism|gelmi|gorunm|sistem|neden|taze|okunm/.test(duz);

  if (arama.liste.length && (arama.kodlu || (niyet && !rapor))) return urunRaporu(metin, veri, arama, simdi);
  if (sistem) return sistemRaporu(veri, simdi);
  if (satisSorusu) {
    const d = donemler(bugunIst(simdi));
    const sec = /bugun/.test(duz) ? d.bugun : /hafta/.test(duz) ? d.hafta : /30|otuz/.test(duz) ? d.otuz : /\b7\b|yedi/.test(duz) ? d.yedi : /\bay\b|bu ay|aylik/.test(duz) ? d.ay : d.bugun;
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
