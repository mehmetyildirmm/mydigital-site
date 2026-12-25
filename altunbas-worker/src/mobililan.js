/* Mobil "ilan fiyati ve komisyon" sorgusu. Kayitli katalogu (KV barkodBilgi)
 * okur; pazaryerine istek atmaz, yazma yapmaz. Hesap masaustu BekoBot ile
 * ayni: komisyon = yuvarla(fiyat * oran + 1e-7) / 100. */
const ESKI = 12 * 3600_000;
export const ILAN_LIMIT = 6;

const norm = (x) => String(x ?? "").toLocaleUpperCase("tr-TR")
  .replace(/İ/g, "I").replace(/[^A-Z0-9ÇĞÖŞÜ]/g, "");

export function komisyonHesabi(fiyat, oran) {
  if (!(fiyat > 0) || !(oran > 0)) return { komisyon: null, kalan: null };
  const komisyon = Math.round(fiyat * oran + 1e-7) / 100;
  return { komisyon, kalan: Math.round((fiyat - komisyon) * 100) / 100 };
}

function eslesenler(satirlar, ara) {
  const k = norm(ara);
  const tam = satirlar.filter((x) => [x.barkod, x.stokKodu, x.model].some((a) => a && norm(a) === k));
  if (tam.length) return tam;
  /* "BM 4144", "B 100" gibi model kalibi: B100, B1000'i tutmasin. */
  const m = String(ara).match(/(?:^|[^a-z0-9çğıöşü])([a-zçğıöşü]{1,6})[\s-]?(\d{3,5})(?![0-9.,])/i);
  if (!m) return [];
  const re = new RegExp("(^|[^A-Z0-9])" + norm(m[1]) + "[\\s_-]*" + m[2] + "($|[^0-9])");
  return satirlar.filter((x) => re.test(`${x.ad ?? ""} ${x.model ?? ""}`.toLocaleUpperCase("tr-TR").replace(/İ/g, "I")));
}

export function ilanAra(katalog, ara, { fiyat = null, simdi = Date.now() } = {}) {
  const sorgu = String(ara ?? "").trim().slice(0, 60);
  const sonuc = { sorgu, kanal: "Trendyol", okunma: null, eski: true, toplam: 0, satirlar: [], durum: "tamam" };
  if (norm(sorgu).length < 3) return { ...sonuc, durum: "kisa-sorgu" };
  if (katalog?.surum !== 2 || !katalog.urun) return { ...sonuc, durum: "katalog-yok" };
  const zaman = Date.parse(katalog.baslangic ?? katalog.zaman);
  sonuc.okunma = Number.isFinite(zaman) ? new Date(zaman).toISOString() : null;
  sonuc.eski = !(Number.isFinite(zaman) && simdi - zaman < ESKI);
  const satirlar = Object.entries(katalog.urun).map(([barkod, u]) => ({ ...u, barkod }));
  /* Eski bicimli katalogda stok kodu/komisyon alani hic yoktur; bunu soyle. */
  sonuc.alanlarEksik = satirlar.length > 0 && satirlar.every((x) => x.komisyon === undefined);
  const bulunan = eslesenler(satirlar, sorgu);
  if (!bulunan.length) return { ...sonuc, durum: "bulunamadi" };
  const senaryo = Number(fiyat) > 0 && Number.isFinite(Number(fiyat)) ? Number(fiyat) : null;
  sonuc.toplam = bulunan.length;
  sonuc.satirlar = bulunan.slice(0, ILAN_LIMIT).map((x) => {
    const f = senaryo ?? (x.fiyat > 0 ? x.fiyat : null);
    const oran = x.komisyon > 0 ? x.komisyon : null;
    return { ad: x.ad ?? null, barkod: x.barkod, stokKodu: x.stokKodu ?? null,
      ilanFiyati: x.fiyat ?? null, fiyat: f, senaryo: senaryo !== null, oran, ...komisyonHesabi(f, oran) };
  });
  return sonuc;
}
