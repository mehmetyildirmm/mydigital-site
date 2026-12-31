import { BB_ONEKI, firsatSirala, dogrulanmisOlcum } from "./buyboxfirsat.js";

const TAZELIK = 3 * 3600_000;
export const MOBIL_BB_LIMIT = 15;
/* Siralama sayfalamadan ONCE yapilir; bu yuzden tum kayitlar okunur.
   Tavan asilirsa gizlenmez, yanitta ve ekranda "eksik" diye yazilir. */
export const MOBIL_BB_TAVAN = 300;
const MOBIL_BB_LISTE_TURU = 2;
const KV_TOPLU_SINIR = 100; /* KV bulk get: cagri basina en fazla 100 anahtar */

async function bbAnahtarlari(env) {
  const prefix = BB_ONEKI+"trendyol:", adlar = [];
  let imlec, tamam = false;
  for (let tur = 0; tur < MOBIL_BB_LISTE_TURU && !tamam && adlar.length <= MOBIL_BB_TAVAN; tur++) {
    const s = await env.DURUM.list({prefix, limit:1000, ...(imlec ? {cursor:imlec}: {})});
    for (const k of s.keys || []) if (k.name.startsWith(prefix)) adlar.push(k.name);
    tamam = s.list_complete === true; imlec = s.cursor;
    if (!imlec) break;
  }
  return { adlar: adlar.slice(0,MOBIL_BB_TAVAN), eksik: !tamam || adlar.length > MOBIL_BB_TAVAN };
}
const tarih = x => typeof x === "string" && Number.isFinite(Date.parse(x)) ? x : null;
const sayi = x => typeof x === "number" && Number.isFinite(x) ? x : null;
const metin = (x, n=200) => typeof x === "string" ? x.slice(0,n) : null;
const taze = (x, simdi) => tarih(x) !== null && simdi-Date.parse(x) >= 0 && simdi-Date.parse(x) < TAZELIK;

/* Toplu okuma cagri sayisini azaltir; gunluk okuma kotasi yine anahtar basinadir. */
async function bbKayitlari(env, adlar) {
  const gruplar = [];
  for (let i = 0; i < adlar.length; i += KV_TOPLU_SINIR) gruplar.push(adlar.slice(i,i+KV_TOPLU_SINIR));
  const haritalar = await Promise.all(gruplar.map(g=>env.DURUM.get(g,"json")));
  return gruplar.flatMap((g,i)=>g.map(ad=>haritalar[i].get(ad) ?? null));
}

/** A bounded, read-only view of stored records. No marketplace requests or writes. */
export async function mobilBuyboxOku(env, durumOku, {cursor, bildirimYetkisi=false, simdi=Date.now()}={}) {
  const bas = /^\d{1,4}$/.test(cursor || "") ? Number(cursor) : 0;
  const [katalog, durum, liste, gecmis] = await Promise.all([
    env.DURUM.get("barkodBilgi","json"), durumOku(),
    bbAnahtarlari(env),
    bildirimYetkisi && !bas ? env.DURUM.get("bildirimler","json") : Promise.resolve(null),
  ]);
  const katalogGuncel = katalog?.surum === 2 && taze(katalog.baslangic,simdi);
  const kayitlar = await bbKayitlari(env, liste.adlar);
  /* Listelenip okunamayan kayit varsa siralama tam sayilmaz. */
  const eksik = liste.eksik || kayitlar.includes(null);
  /* firsatSirala kararlidir: once barkoda dizmek esit sira/farkta sirayi sabitler. */
  const acik = kayitlar.filter(f=>f && f.pazar==="trendyol" && f.aktif!==false)
    .sort((a,b)=>String(a.barkod) < String(b.barkod) ? -1 : String(a.barkod) > String(b.barkod) ? 1 : 0);
  const firsatlar = firsatSirala(acik.map(f=>{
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
    firsatlar: firsatlar.slice(bas,bas+MOBIL_BB_LIMIT),
    sonraki: bas+MOBIL_BB_LIMIT < firsatlar.length ? String(bas+MOBIL_BB_LIMIT) : null,
    siralama:{ acik:firsatlar.length, ilk:firsatlar.length > bas ? bas+1 : 0,
      tavan:MOBIL_BB_TAVAN, eksik },
    bildirimler: Array.isArray(gecmis) ? gecmis.filter(b=>typeof b?.imza==="string" && b.imza.startsWith("bbfirsat-"))
      .slice(0,8).map(b=>({zaman:tarih(b.zaman), metin:metin(b.metin,700)})):[],
    hepsiburada:"Hepsiburada yakın yarışlar aşağıdaki Hepsiburada · Buybox özeti kartındadır; otomatik bildirim üretilmez.",
    not:"Fiyat farkı gözlemdir; fiyat önerisi değildir. Maliyet, komisyon ve kargo bilinmeden kârlılık hesaplanamaz."
  };
}
