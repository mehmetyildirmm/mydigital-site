import { BB_ONEKI, firsatSirala, dogrulanmisOlcum } from "./buyboxfirsat.js";

const TAZELIK = 3 * 3600_000;
export const MOBIL_BB_LIMIT = 15;
const tarih = x => typeof x === "string" && Number.isFinite(Date.parse(x)) ? x : null;
const sayi = x => typeof x === "number" && Number.isFinite(x) ? x : null;
const metin = (x, n=200) => typeof x === "string" ? x.slice(0,n) : null;
const taze = (x, simdi) => tarih(x) !== null && simdi-Date.parse(x) >= 0 && simdi-Date.parse(x) < TAZELIK;

/** A bounded, read-only view. No marketplace requests, writes or full scans. */
export async function mobilBuyboxOku(env, durumOku, {cursor, bildirimYetkisi=false, simdi=Date.now()}={}) {
  const [katalog, durum, liste, gecmis] = await Promise.all([
    env.DURUM.get("barkodBilgi","json"), durumOku(),
    env.DURUM.list({prefix: BB_ONEKI+"trendyol:", limit:MOBIL_BB_LIMIT, ...(cursor ? {cursor}: {})}),
    bildirimYetkisi && !cursor ? env.DURUM.get("bildirimler","json") : Promise.resolve(null),
  ]);
  const katalogGuncel = katalog?.surum === 2 && taze(katalog.baslangic,simdi);
  const kayitlar = await Promise.all((liste.keys || []).slice(0,MOBIL_BB_LIMIT)
    .filter(k=>k.name.startsWith(BB_ONEKI+"trendyol:")).map(k=>env.DURUM.get(k.name,"json")));
  const firsatlar = firsatSirala(kayitlar.filter(f=>f && f.pazar==="trendyol" && f.aktif!==false).map(f=>{
    const olcum=dogrulanmisOlcum(f,durum?.buyboxOlcumler?.[f.barkod]);
    const olculme=olcum?.olculme ?? f.olculme, fiyatZamani=olcum?.fiyatZamani ?? f.fiyatZamani;
    const guncelUrun = katalogGuncel && Object.hasOwn(katalog.urun||{},f.barkod) ? katalog.urun[f.barkod] : null;
    const olcumGecerli = durum?.buyboxOlcumler == null || !!olcum;
    const guncel = olcumGecerli && !!guncelUrun && guncelUrun.fiyat===f.bizimFiyat && guncelUrun.stok!==0
      && taze(olculme,simdi) && taze(fiyatZamani,simdi);
    return { barkod:metin(f.barkod,80), ad:metin(f.ad), sira:sayi(f.sira),
      bizimFiyat:sayi(f.bizimFiyat), buyboxFiyat:sayi(f.buyboxFiyat), fark:sayi(f.fark),
      farkYuzde:sayi(f.farkYuzde), stok:sayi(f.stok), olculme:tarih(olculme),
      fiyatZamani:tarih(fiyatZamani), sinifEtiketi:metin(f.sinifEtiketi,80),
      tazelik:guncel?"taze":"bayat-veya-dogrulanamadi" };
  }));
  const d = durum?.buyboxSonDilim;
  return { kaynak:"Kayıtlı Trendyol ölçümleri", sonTarama:d ? {
      zaman:tarih(d.zaman), durum:metin(d.durum,80), aciklama:metin(d.aciklama),
      okunan:sayi(d.okunan), adet:sayi(d.adet), fiyatsiz:sayi(d.fiyatsiz)
    }:null,
    katalog:{ zaman:tarih(katalog?.zaman), guncel:!!katalogGuncel,
      kapsamTam:katalogGuncel && typeof katalog.kapsamTam==="boolean"?katalog.kapsamTam:null,
      barkod:katalogGuncel?Object.keys(katalog.urun||{}).length:null },
    firsatlar, sonraki:liste.list_complete?null:metin(liste.cursor,2048),
    bildirimler: Array.isArray(gecmis) ? gecmis.filter(b=>typeof b?.imza==="string" && b.imza.startsWith("bbfirsat-"))
      .slice(0,8).map(b=>({zaman:tarih(b.zaman), metin:metin(b.metin,700)})):[],
    hepsiburada:"Bu ekranda Hepsiburada otomatik Buybox fırsatları henüz bağlı değil.",
    not:"Fiyat farkı gözlemdir; fiyat önerisi değildir. Maliyet, komisyon ve kargo bilinmeden kârlılık hesaplanamaz."
  };
}
