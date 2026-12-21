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
export const BB_AZAMI_BILDIRIM = 3;                  /* bir turda en fazla 3 bildirim */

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
  if (satir.sira === 1) return null;                  /* buybox zaten bizde */
  if (satir.bizim == null || satir.buybox == null) return null;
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
export async function firsatlariIsle(env, { satirlar = [], pazar = "trendyol", simdi = Date.now() } = {}) {
  const cikarilan = [];
  for (const s of satirlar) {
    const f = firsatCikar(s, pazar);
    if (f) cikarilan.push(f);
  }
  const sirali = firsatSirala(cikarilan);
  const bekleyen = [];
  let degismeyen = 0;
  let yeniVeyaDegisen = 0;

  for (const f of sirali.slice(0, BB_AZAMI_KAYIT)) {
    const anahtar = BB_ONEKI + f.pazar + ":" + f.barkod;
    const onceki = await env.DURUM.get(anahtar, "json");
    const iz = parmakIzi(f);
    const degisti = !onceki || onceki.parmakIzi !== iz;
    let kayit;

    if (degisti) {
      yeniVeyaDegisen++;
      kayit = {
        ...f,
        parmakIzi: iz,
        ilkGorulme: onceki?.ilkGorulme || f.olculme,
        /* Artık her tarama değil, yalnızca parmak izi değişikliği sayılır. */
        gorulmeSayisi: (onceki?.gorulmeSayisi || 0) + 1,
        oncekiFarkYuzde: onceki ? onceki.farkYuzde ?? null : null,
        sonBildirim: null,
        bildirimBekliyor: true,
        degisti: !!onceki,
      };
      await env.DURUM.put(anahtar, JSON.stringify(kayit));
    } else {
      kayit = onceki;
      degismeyen++;
    }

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
    bildirilmemeNedeni: degismeyen
      ? "Değişmeyen fırsatlar tekrar KV'ye yazılmaz ve bildirilmez."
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
export async function firsatBildirimiOnayla(env, f, simdi = Date.now()) {
  const anahtar = BB_ONEKI + f.pazar + ":" + f.barkod;
  const onceki = await env.DURUM.get(anahtar, "json");
  if (!onceki || onceki.parmakIzi !== parmakIzi(f)) {
    return { onaylandi: false, sebep: "kayit-yok-veya-degisti" };
  }
  if (onceki.bildirimBekliyor === false && onceki.sonBildirim) {
    return { onaylandi: true, zatenOnayli: true };
  }
  await env.DURUM.put(anahtar, JSON.stringify({
    ...onceki,
    sonBildirim: new Date(simdi).toISOString(),
    bildirimBekliyor: false,
  }));
  return { onaylandi: true };
}

/* Kayıtlı fırsatları okur. Dizin kaydı KULLANILMAZ (yarış durumu). */
export async function firsatListesi(env, { pazar = null, sinif = null, enFazla = 50 } = {}) {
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
    if (!v) continue;
    if (pazar && v.pazar !== pazar) continue;
    if (sinif && v.sinif !== sinif) continue;
    kayitlar.push(v);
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
  return `bbfirsat-${f.pazar}-${f.barkod}-${f.sira}-${Math.round((f.farkYuzde || 0) * 2) / 2}`;
}
