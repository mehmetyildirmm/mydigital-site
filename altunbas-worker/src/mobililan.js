/* Mobil "ilan fiyati ve komisyon" sorgusu. Kayitli katalogu (KV barkodBilgi)
 * okur; pazaryerine istek atmaz, yazma yapmaz. Hesap masaustu BekoBot ile
 * ayni: komisyon = yuvarla(fiyat * oran + 1e-7) / 100. */
import { uaUrunAra, uaNorm } from "./urun-arama.js";

const ESKI = 12 * 3600_000;
export const ILAN_LIMIT = 6;

export function komisyonHesabi(fiyat, oran) {
  if (!(fiyat > 0) || !(oran > 0)) return { komisyon: null, kalan: null };
  const komisyon = Math.round(fiyat * oran + 1e-7) / 100;
  return { komisyon, kalan: Math.round((fiyat - komisyon) * 100) / 100 };
}

export function ilanAra(katalog, ara, { fiyat = null, simdi = Date.now() } = {}) {
  const sorgu = String(ara ?? "").trim().slice(0, 200);
  const sonuc = { sorgu, kanal: "Trendyol", okunma: null, eski: true, toplam: 0, satirlar: [], oneriler: [], taranan: 0, durum: "tamam" };
  if (uaNorm(sorgu).length < 3) return { ...sonuc, durum: "kisa-sorgu" };
  if (katalog?.surum !== 2 || !katalog.urun) return { ...sonuc, durum: "katalog-yok" };
  const zaman = Date.parse(katalog.baslangic ?? katalog.zaman);
  sonuc.okunma = Number.isFinite(zaman) ? new Date(zaman).toISOString() : null;
  sonuc.eski = !(Number.isFinite(zaman) && simdi - zaman < ESKI);
  const cevir = (o, satista) => Object.entries(o ?? {}).map(([barkod, u]) => ({ ...u, barkod, satista }));
  const satistakiler = cevir(katalog.urun, true);
  const satirlar = [...satistakiler, ...cevir(katalog.diger, false)];
  sonuc.taranan = satirlar.length;
  /* Eski bicimli katalogda stok kodu/komisyon alani hic yoktur; bunu soyle. */
  sonuc.alanlarEksik = satistakiler.length > 0 && satistakiler.every((x) => x.komisyon === undefined);
  const arama = uaUrunAra(satirlar, sorgu);
  const bulunan = [...arama.liste].sort((a, b) => b.satista - a.satista);
  if (!bulunan.length) {
    return { ...sonuc, durum: "bulunamadi", oneriler: arama.oneriler.map((r) => ({ ad: r.ad ?? null, kod: r.stokKodu || r.barkod })) };
  }
  const senaryo = Number(fiyat) > 0 && Number.isFinite(Number(fiyat)) ? Number(fiyat) : null;
  sonuc.toplam = bulunan.length;
  sonuc.satirlar = bulunan.slice(0, ILAN_LIMIT).map((x) => {
    const f = senaryo ?? (x.satista && x.fiyat > 0 ? x.fiyat : null);
    const oran = x.komisyon > 0 ? x.komisyon : null;
    return { ad: x.ad ?? null, barkod: x.barkod, stokKodu: x.stokKodu ?? null,
      satista: x.satista, ilanFiyati: x.fiyat ?? null, fiyat: f, senaryo: senaryo !== null, oran, ...komisyonHesabi(f, oran) };
  });
  return sonuc;
}
