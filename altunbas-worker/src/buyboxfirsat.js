/* ================================================================
 * PROAKTİF BUYBOX FIRSAT MOTORU — Mehmet Bey 21.12.2026, Öncelik 1
 *
 * ÖNCEKİ DURUM (neden yeniden yazıldı):
 *  - Zamanlanmış iş yalnızca SAYIYORDU: "3 üründe 2. sıradayız". Hangi ürün,
 *    fark ne kadar, rakip hangi fiyatta — hiçbiri yoktu. Sayı bir fırsat
 *    değildir; üzerine iş yapılamaz.
 *  - Bildirim imzası tarama penceresine bağlıydı (buybox-2-${bas}-${yakin}).
 *    Pencere 30'ar barkod kayarak döndüğü için AYNI fırsat, hiç değişmemiş
 *    olmasına ragmen her turda yeni imzayla yeniden bildiriliyordu. Mehmet
 *    Bey bunu acikca yasakladi: "Ayni firsat degismeden tekrar tekrar
 *    bildirim gonderme."
 *
 * BU MOTORUN KURALLARI:
 *  - Fırsat ÜRÜN bazındadır. Her kaydın barkodu, adı, bizim fiyatımız,
 *    buybox fiyatı, farkı ve sırası vardır.
 *  - FİYAT ÖNERMEZ. Alış maliyeti ve giderler bilinmeden bir fiyatın
 *    düşürülüp düşürülemeyeceği söylenemez. Bu dosyada fiyat düşürme
 *    tavsiyesi üreten tek satır yoktur ve bir test bunu arar.
 *  - FİYAT VEYA STOK DEĞİŞTİRMEZ. Hiçbir yazma ucuna dokunmaz.
 *  - Parmak izi: barkod + sıra + yuvarlanmış fark. Fırsat DEĞİŞMEDİKÇE
 *    yeniden bildirilmez. Değişirse (fark kapandı, sıra düştü) bildirilir.
 *  - Dizin kaydı YOKTUR. 21.12.2026'da CRM tarafında tek bir dizin kaydına
 *    okuyup yazmak, KV eventual consistent oldugu icin kayitlari gorunmez
 *    yapmisti. Burada ayni hata tekrarlanmaz: listeleme KV list() iledir.
 * ================================================================ */

export const BB_ONEKI = "firsat:bb:";
export const BB_SESSIZLIK_MS = 12 * 60 * 60 * 1000;  /* aynı fırsat 12 saat içinde tekrar bildirilmez */
export const BB_AZAMI_KAYIT = 400;
export const VERI_TAZELIK_MS = 3 * 60 * 60 * 1000;
export const BB_AZAMI_BILDIRIM = 3;
export const BB_GUNLUK_EK_YAZMA = 160;
/* Deterministic budget; count only extra Buybox writes, not the existing
   scheduled status write. The global counter is a conservative secondary guard,
   not an account-wide guarantee. */
export function buyboxYazmaButcesi(d, gun, toplam=0) {
  const eski=d.buyboxYazmaButcesi;
  let n=eski?.gun===gun ? Number(eski.adet)||0 : 0;
  return {
    kalan:()=>Math.max(0,Math.min(BB_GUNLUK_EK_YAZMA-n,700-toplam)),
    harca:()=>{n++; toplam++; d.buyboxYazmaButcesi={gun,adet:n};}
  };
}
// Exact observed values, NOT a rounded notification fingerprint.
export function olcumImzasi(f) {
  return JSON.stringify([f.bizimFiyat,f.buyboxFiyat,f.sira,f.stok,f.fark,f.farkYuzde]);
}
export function dogrulanmisOlcum(f, olcum) {
  if (!olcum || olcum.iz!==olcumImzasi(f)) return null;
  return {olculme:olcum.zaman,fiyatZamani:olcum.fiyatZamani};
}                  /* bir turda en fazla 3 bildirim */

/* Yakınlık sınıfları: buybox fiyatının ne kadar üstündeyiz.
   Mehmet Bey'in istediği %0-1 / %1-3 / %3-5 ayrımı. */
export const SINIFLAR = [
  { ad: "cok-yakin",  altSinir: 0,  ustSinir: 1,  etiket: "%0-1 — çok yakın" },
  { ad: "yakin",      altSinir: 1,  ustSinir: 3,  etiket: "%1-3 — yakın" },
  { ad: "ulasilabilir", altSinir: 3, ustSinir: 5, etiket: "%3-5 — ulaşılabilir" },
];

export function sinifBul(farkYuzde) {
  if (farkYuzde == null || !Number.isFinite(farkYuzde)) return null;
  if (farkYuzde <= 0) return null;                   /* zaten eşit veya altındayız */
  for (const s of SINIFLAR) if (farkYuzde > s.altSinir && farkYuzde <= s.ustSinir) return s;
  return null;                                        /* %5 üstü: kazanmaya yakın değil */
}

/* Bir buybox satırından fırsat kaydı. Fırsat DEĞİLSE null döner. */
export function firsatCikar(satir, pazar = "trendyol") {
  if (!satir || !satir.barkod) return null;
  if (!Number.isInteger(satir.sira) || satir.sira <= 1 || satir.stok === 0) return null;                  /* buybox zaten bizde */
  if (!(satir.bizim > 0) || !(satir.buybox > 0)) return null;
  const sinif = sinifBul(satir.farkYuzde);
  if (!sinif) return null;

  return {
    pazar,
    barkod: satir.barkod,
    ad: satir.ad || null,
    bizimFiyat: satir.bizim,
    buyboxFiyat: satir.buybox,
    fark: satir.fark,
    farkYuzde: satir.farkYuzde,
    sira: satir.sira ?? null,
    cokSatici: !!satir.cokSatici,
    stok: satir.stok ?? null,
    fiyatZamani: satir.fiyatZamani ?? null,
    rakipFiyat: satir.ikinciFiyat ?? null,
    sinif: sinif.ad,
    sinifEtiketi: sinif.etiket,
    /* Burada bir FİYAT ÖNERİSİ YOKTUR ve olmayacaktır. */
    kararNotu: "Bu bir GÖZLEMDIR, fiyat önerisi DEĞİLDİR. Alış maliyeti ve "
      + "giderler bilinmeden bu farkın kapatılmasının kârlı olup olmadığı "
      + "HESAPLANAMAZ. Fiyat değiştirilmedi.",
    eksikVeri: ["alisMaliyeti", "kargoGideri"],
    olculme: new Date().toISOString(),
  };
}

/* Parmak izi: fırsatın DEĞİŞİP değişmediğini anlatır.
   Fark yüzdesi 0,5 puanlık basamaklara yuvarlanır ki ondalık gürültü
   her turda "yeni fırsat" gibi görünmesin. */
export function parmakIzi(f) {
  const basamak = Math.round((f.farkYuzde || 0) * 2) / 2;
  return `${f.pazar}|${f.barkod}|${f.sira}|${basamak}`;
}

/* Önceliklendirme: önce sıraya (2. sıra 5. sıradan iyidir), sonra farka. */
export function firsatSirala(firsatlar) {
  return [...firsatlar].sort((a, b) => {
    const sa = a.sira ?? 99, sb = b.sira ?? 99;
    if (sa !== sb) return sa - sb;
    return (a.farkYuzde ?? 99) - (b.farkYuzde ?? 99);
  });
}

/* KV tasarrufu: aynı fırsat her taramada tekrar yazılmaz.
 * Bildirim üst limiti aşılırsa bekleyen fırsat kayıtta kalır.
 * Bildirim ancak gerçekten kaydedildikten sonra onaylanır. */
export async function firsatlariIsle(env, { satirlar = [], pazar = "trendyol", simdi = Date.now(), yaz = (k,v) => env.DURUM.put(k, JSON.stringify(v)) } = {}) {
  const cikarilan = [];
  const zaman = new Date(simdi).toISOString();
  let kapanan = 0, butceBekleyen = 0;
  const olcumler = [];
  for (const s of satirlar) {
    const f = firsatCikar(s, pazar);
    if (f) { cikarilan.push({...f, olculme: zaman}); continue; }
    // Missing prices or rank are not evidence that an opportunity disappeared.
    if (!s?.barkod || !Number.isInteger(s.sira) || s.sira < 1 ||
        !(s.bizim > 0) || !(s.buybox > 0) || !Number.isFinite(s.farkYuzde)) continue;
    const anahtar = BB_ONEKI + pazar + ":" + s.barkod;
    const onceki = await env.DURUM.get(anahtar, "json");
    if (onceki && onceki.aktif !== false) {
      if (await yaz(anahtar, {...onceki, aktif: false, kapanma: zaman,
        bildirimBekliyor: false, kapanmaNedeni: "son ölçümde fırsat değil"}) === false) butceBekleyen++;
      else kapanan++;
    }
  }
  const sirali = firsatSirala(cikarilan);
  const bekleyen = [];
  let degismeyen = 0;
  let yeniVeyaDegisen = 0;

  for (const f of sirali.slice(0, BB_AZAMI_KAYIT)) {
    const anahtar = BB_ONEKI + f.pazar + ":" + f.barkod;
    const onceki = await env.DURUM.get(anahtar, "json");
    const iz = parmakIzi(f);
    const degisti = !onceki || onceki.aktif === false || onceki.parmakIzi !== iz;
    let kayit;

    if (degisti) {
      yeniVeyaDegisen++;
      kayit = {
        ...f,
        aktif: true,
        parmakIzi: iz,
        ilkGorulme: onceki?.ilkGorulme || f.olculme,
        bildirimSurumu: (onceki?.bildirimSurumu || 0) + 1,
        /* Artık her tarama değil, yalnızca parmak izi değişikliği sayılır. */
        gorulmeSayisi: (onceki?.gorulmeSayisi || 0) + 1,
        oncekiFarkYuzde: onceki ? onceki.farkYuzde ?? null : null,
        sonBildirim: null,
        bildirimBekliyor: true,
        degisti: !!onceki,
      };
      if (await yaz(anahtar, kayit) === false) {butceBekleyen++; continue;}
    } else {
      const alanlar = ["ad","bizimFiyat","buyboxFiyat","fark","farkYuzde","stok","rakipFiyat","sinif","cokSatici"];
      const veriDegisti = alanlar.some(k => onceki[k] !== f[k]);
      kayit = onceki;
      if (veriDegisti) {
        kayit = {...onceki, ...f, aktif: true};
        if (await yaz(anahtar, kayit) === false) {butceBekleyen++; continue;}
      }
      degismeyen++;
    }

    olcumler.push({barkod:f.barkod, iz:olcumImzasi(f), zaman:f.olculme, fiyatZamani:f.fiyatZamani});

    /* Eski kayıtlarda bekliyor alanı yoktur; sonBildirim yoksa beklesin.
       Onaylanmış, değişmemiş fırsat 12 saat sonra tekrar bildirilmez. */
    if (kayit.bildirimBekliyor === true ||
        (kayit.sonBildirim == null && kayit.bildirimBekliyor !== false)) {
      bekleyen.push(kayit);
    }
  }

  return {
    pazar,
    taranan: satirlar.length,
    firsat: sirali.length,
    bildirilecek: bekleyen.slice(0, BB_AZAMI_BILDIRIM),
    bildirimBekleyen: bekleyen.length,
    bildirimLimitindenBekleyen: Math.max(0, bekleyen.length - BB_AZAMI_BILDIRIM),
    bildirilmeyen: degismeyen,
    degisenKayit: yeniVeyaDegisen,
    kapanan, butceBekleyen, olcumler,
    bildirilmemeNedeni: degismeyen
      ? "Değişmeyen fırsatlar tekrar bildirilmez; değerler değişirse kayıt yenilenir; tazelik ayrı ölçüm damgasından okunur."
      : null,
    sayimlar: {
      cokYakin: sirali.filter((x) => x.sinif === "cok-yakin").length,
      yakin: sirali.filter((x) => x.sinif === "yakin").length,
      ulasilabilir: sirali.filter((x) => x.sinif === "ulasilabilir").length,
    },
  };
}

/* Bildirim kaydı başarıyla yazıldıktan veya daha önce kaydedilmiş aynı
 * bildirimin tekrarı engellendikten sonra çağrılır. Eski onay yeni bir
 * parmak izini susturamaz. */
export async function firsatBildirimiOnayla(env, f, simdi = Date.now(), yaz = (k,v) => env.DURUM.put(k, JSON.stringify(v))) {
  const anahtar = BB_ONEKI + f.pazar + ":" + f.barkod;
  const onceki = await env.DURUM.get(anahtar, "json");
  if (!onceki || onceki.aktif === false || onceki.parmakIzi !== parmakIzi(f) || onceki.bildirimSurumu !== f.bildirimSurumu) {
    return { onaylandi: false, sebep: "kayit-yok-veya-degisti" };
  }
  if (onceki.bildirimBekliyor === false && onceki.sonBildirim) {
    return { onaylandi: true, zatenOnayli: true };
  }
  if (await yaz(anahtar, {
    ...onceki,
    sonBildirim: new Date(simdi).toISOString(),
    bildirimBekliyor: false,
  }) === false) return {onaylandi:false,sebep:"butce"};
  return { onaylandi: true };
}

/* Kayıtlı fırsatları okur. Dizin kaydı KULLANILMAZ (yarış durumu). */
export async function firsatListesi(env, { pazar = null, sinif = null, enFazla = 50, olcumler = null } = {}) {
  const anahtarlar = [];
  let imlec;
  do {
    const sayfa = await env.DURUM.list({ prefix: BB_ONEKI, cursor: imlec, limit: 1000 });
    for (const k of sayfa.keys || []) anahtarlar.push(k.name);
    imlec = sayfa.list_complete ? null : sayfa.cursor;
  } while (imlec && anahtarlar.length < BB_AZAMI_KAYIT);

  const kayitlar = [];
  for (const a of anahtarlar) {
    const v = await env.DURUM.get(a, "json");
    if (!v || v.aktif === false) continue;
    if (pazar && v.pazar !== pazar) continue;
    if (sinif && v.sinif !== sinif) continue;
    const o=dogrulanmisOlcum(v,olcumler?.[v.barkod]);
    const zaman=o?.olculme ?? v.olculme;
    const yas=Date.now()-Date.parse(zaman);
    kayitlar.push({...v,...(o||{}), tazelik: (olcumler==null || !!o) && yas>=0 && yas<VERI_TAZELIK_MS ? "taze" : "bayat"});
  }
  const sirali = firsatSirala(kayitlar);
  return {
    toplam: anahtarlar.length,
    suzmedenSonra: kayitlar.length,
    donen: Math.min(sirali.length, enFazla),
    kaynak: "KV list() — dizin kaydi KULLANILMIYOR",
    uyari: "Bunlar OLCULEN fiyat farklaridir. FIYAT ONERISI DEGILDIR ve hicbir "
      + "fiyat degistirilmemistir. Alis maliyeti bilinmeden karlilik hesaplanamaz.",
    sayimlar: {
      cokYakin: kayitlar.filter((x) => x.sinif === "cok-yakin").length,
      yakin: kayitlar.filter((x) => x.sinif === "yakin").length,
      ulasilabilir: kayitlar.filter((x) => x.sinif === "ulasilabilir").length,
    },
    firsatlar: sirali.slice(0, enFazla),
  };
}

/* Bildirim metni. Ürünü ADIYLA ve FARKIYLA söyler; sayı vermekle yetinmez. */
export function bildirimMetni(f) {
  const ad = f.ad ? f.ad.slice(0, 48) : f.barkod;
  const pz = f.pazar === "trendyol" ? "Trendyol" : "Hepsiburada";
  const degisim = f.degisti && f.oncekiFarkYuzde != null
    ? ` (önceki fark %${f.oncekiFarkYuzde})` : "";
  return `${pz} buybox fırsatı: ${ad} — ${f.sira}. sıradayız, `
    + `fiyatımız ${f.bizimFiyat} TL, buybox ${f.buyboxFiyat} TL, `
    + `fark ${f.fark} TL (%${f.farkYuzde})${degisim}. `
    + `Maliyet bilinmediği için kârlılık hesaplanamadı; fiyat DEĞİŞTİRİLMEDİ.`;
}

/* Bildirim imzası ÜRÜNE bağlıdır, tarama penceresine DEĞİL.
   Eski imza buybox-2-${bas}-${yakin} idi: pencere kaydikca ayni firsat
   yeni imzayla tekrar tekrar bildiriliyordu. */
export function bildirimImzasi(f) {
  return `bbfirsat-${f.pazar}-${f.barkod}-${f.sira}-${Math.round((f.farkYuzde || 0) * 2) / 2}${f.bildirimSurumu ? "-v"+f.bildirimSurumu : ""}`;
}

// Existing stock poll already reads every page. Build a complete snapshot without
// calling the product API again. Never publish mixed or incomplete page sets.
export function katalogSayfasi(taslak, {sayfa, toplamSayfa, toplamUrun, urunSayisi,
    surum, satirlar, simdi = Date.now()}) {
  if (!Number.isInteger(sayfa) || sayfa < 0 ||
      !Number.isInteger(toplamSayfa) || toplamSayfa < 1 ||
      !Number.isInteger(toplamUrun) || toplamUrun < 0 ||
      sayfa >= toplamSayfa || surum !== "v2") return {taslak:null, bilgi:null};
  if (sayfa === 0) taslak = {sonraki:0, toplamSayfa, toplamUrun, okunan:0,
    baslangic:new Date(simdi).toISOString(), urun:{}, diger:{}, eksikBarkod:0};
  if (!taslak || taslak.sonraki !== sayfa || taslak.toplamSayfa !== toplamSayfa ||
      taslak.toplamUrun !== toplamUrun) return {taslak:null,bilgi:null};
  const urun = {...taslak.urun};
  /* Satışta olmayanlar yalnız ürün araması içindir; Buybox sayımları "urun"dan yapılır. */
  const diger = {...taslak.diger};
  let eksikBarkod = taslak.eksikBarkod;
  for (const x of satirlar) {
    if (!x.satista) {
      if (x.barkod) diger[x.barkod] = {ad:x.ad || null, model:x.model ?? null, stokKodu:x.stokKodu ?? null};
      continue;
    }
    if (!x.barkod) { eksikBarkod++; continue; }
    urun[x.barkod] = {ad:x.ad || null, fiyat:Number(x.fiyat) > 0 ? Number(x.fiyat) : null,
      stok:x.stok ?? null, fiyatZamani:new Date(simdi).toISOString(),
      model:x.model ?? null, stokKodu:x.stokKodu ?? null, komisyon:Number(x.komisyon) > 0 ? Number(x.komisyon) : null};
  }
  const yeni={...taslak, urun, diger, eksikBarkod, okunan:taslak.okunan+urunSayisi, sonraki:sayfa+1};
  if (yeni.sonraki < toplamSayfa) return {taslak:yeni,bilgi:null};
  return {taslak:null, bilgi: yeni.okunan === toplamUrun ? {
    surum:2, zaman:new Date(simdi).toISOString(), baslangic:yeni.baslangic,
    kapsamTam:eksikBarkod === 0, toplamSayfa, toplamUrun, eksikBarkod, urun, diger
  } : null};
}
