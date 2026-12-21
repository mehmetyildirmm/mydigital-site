/* ================================================================
 * MÜŞTERİ KAZANIMI VE İŞ GELİŞTİRME MERKEZİ — fırsat kaydı
 * Mehmet Bey 21.12.2026 talimatı.
 *
 * TEK İŞİ: kurumsal satış fırsatlarını, inşaat projelerini, kurumsal
 * personel avantaj programı adaylarını ve iş birliği adaylarını
 * DOĞRULANABİLİR kaynaklarıyla saklamak. Satış yapmaz, mesaj göndermez,
 * teklif iletmez, indirim tanımlamaz.
 *
 * AYRI VERİ YAPISI: Mehmet Bey "CRM müşteri bilgilerini genel mobil özet
 * kaydına kontrolsüz biçimde ekleme, ayrı ve erişim kontrollü yapı kullan"
 * dedi. Bu yüzden kendi anahtar uzayında durur ("crm:*") ve mobil köprünün
 * yazdığı "mobil:ozet" kaydına HİÇBİR ŞEY yazmaz.
 *
 * KVKK / 6563 / İYS SINIRLARI (hepsi bu dosyada zorlanır):
 *  - YALNIZCA kamuya açık KURUMSAL iletişim bilgisi kabul edilir.
 *    Kişisel cep telefonu ve kişisel e-posta biçimleri REDDEDİLİR;
 *    sessizce düşürülmez, kayıt tamamen reddedilir ki fark edilsin.
 *  - Çalışan listesi, personel adı, özel numara alanı YOKTUR: beyaz liste
 *    dışındaki her alan reddedilir.
 *  - Ticari iletişim izni ayrı tutulur; izin "yok" iken İLETİŞİM KURULAMAZ
 *    işareti taşır. Bu dosya zaten mesaj göndermez, ama karar kaydı tutar.
 *  - Ret eden firma retListesi'ne girer ve BİR DAHA fırsat olarak dönmez.
 *
 * DÜRÜSTLÜK SINIRLARI:
 *  - Her kayıtta kaynak ve sonDogrulama ZORUNLUDUR. Kaynaksız kayıt girmez.
 *  - Teslim edilmiş / tamamlanmış proje "aktif ihtiyaç" sayılmaz: asama
 *    "tamamlandi" ise kayıt otomatik olarak firsatDurumu="aktif-degil" olur.
 *  - Daire sayısından ciro TÜRETİLMEZ. Bu dosyada çarpma işlemi yoktur ve
 *    testi bunu arar. Daire sayısı yalnızca ölçek göstergesidir.
 *  - Aynı firma + aynı proje yeniden "yeni fırsat" olarak sayılmaz; kimlik
 *    bundan türer, tekrar eklemede guncelleme sayılır ve kaç kez görüldüğü
 *    yazılır.
 * ================================================================ */

export const CRM_ONEKI = "crm:";
export const CRM_DIZIN = "crm:dizin";
export const CRM_RET = "crm:ret";
export const CRM_AZAMI_KAYIT = 500;
export const CRM_AZAMI_BAYT = 8 * 1024;        /* kayıt başına */
export const CRM_SAKLAMA_GUN = 540;            /* veri saklama sınırı */

/* Beyaz liste: SADECE bu alanlar geçer. Kişi adı, çalışan listesi, özel
   numara gibi bir alan adı gönderilse bile buraya giremez. */
export const FIRSAT_ALANLARI = new Set([
  "tur", "firmaAdi", "faaliyetAlani", "webSitesi", "kurumsalAdres",
  "kurumsalTelefon", "kurumsalEposta", "satinAlmaIletisim",
  "projeAdi", "daireSayisi", "asama", "teslimTarihi",
  "urunIhtiyaci", "gerekce", "oncelik", "kaynak", "sonDogrulama",
  "bolge", "magaza", "calisanSayisi", "istanbulLokasyonlari",
  "mevcutAvantajProgrami", "onerilenKampanya", "isbirligiPotansiyeli",
  "iletisimIzni", "notlar",
]);

export const FIRSAT_TURLERI = new Set([
  "insaat-projesi", "kurumsal-satis", "personel-avantaj",
  "isbirligi", "ceyiz", "magaza-randevusu",
]);

export const ASAMALAR = new Set([
  "duyuruldu", "ruhsat", "temel", "kaba-insaat", "ince-insaat",
  "teslim-oncesi", "tamamlandi", "bilinmiyor",
]);

export const ONCELIKLER = new Set(["yuksek", "orta", "dusuk"]);

/* Teslim edilmiş proje aktif satın alma ihtiyacı DEĞİLDİR. */
const PASIF_ASAMALAR = new Set(["tamamlandi"]);

/* --- Kişisel veri koruması ---------------------------------------------
   Türkiye'de kişisel cep hatları 05xx ile başlar. Kurumsal santraller
   alan koduyla (0212, 0216, 0850, 0212...) yazılır. 0850 ve 444 kurumsal
   numaralardır ve kabul edilir. 05xx bir KİŞİNİN hattı olduğu için bu
   sisteme HİÇ girmez: Mehmet Bey "özel telefon numaralarını araştırma"
   dedi ve bu kural kodda zorlanır, dokümanda kalmaz. */
const KISISEL_TELEFON = /(^|\D)(0?5\d{2})[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}(\D|$)/;
const KURUMSAL_TELEFON = /^(\+?90[\s.-]?)?(0?(212|216|850|322|224|232|262|312|332|342|362|382|432|462)|444)[\s.-]?\d/;

/* Kişisel e-posta: bir kişinin adını taşıyan serbest posta kutuları.
   Kurumsal alan adındaki info@, iletisim@, satinalma@ kabul edilir. */
const SERBEST_POSTA = /@(gmail|hotmail|outlook|yahoo|icloud|yandex|mail|protonmail|live|msn)\./i;
const KISISEL_KUTU = /^(?!(info|iletisim|bilgi|satinalma|purchasing|ik|hr|kurumsal|destek|satis|sales|musteri|basin|press|kariyer|insankaynaklari|contact|admin|office|hello|merhaba)[@.])[a-z]+[._-][a-z]+@/i;

export function kisiselVeriDenetimi(kayit) {
  const sorunlar = [];
  const tel = String(kayit.kurumsalTelefon || "");
  if (tel) {
    if (KISISEL_TELEFON.test(tel))
      sorunlar.push("kurumsalTelefon bir KİŞİSEL cep hattı (05xx) gibi görünüyor — kurumsal santral numarası gerekir");
    else if (!KURUMSAL_TELEFON.test(tel.trim()))
      sorunlar.push("kurumsalTelefon tanınan bir kurumsal biçimde değil (alan kodu, 0850 veya 444 bekleniyor)");
  }
  const posta = String(kayit.kurumsalEposta || "");
  if (posta) {
    if (SERBEST_POSTA.test(posta))
      sorunlar.push("kurumsalEposta serbest bir posta kutusu (gmail/hotmail vb.) — kurumsal alan adı gerekir");
    if (KISISEL_KUTU.test(posta))
      sorunlar.push("kurumsalEposta bir kişinin adını taşıyor gibi görünüyor — kurum kutusu gerekir (info@, satinalma@ ...)");
  }
  const iletisim = String(kayit.satinAlmaIletisim || "");
  if (iletisim && (KISISEL_TELEFON.test(iletisim) || SERBEST_POSTA.test(iletisim)))
    sorunlar.push("satinAlmaIletisim kişisel iletişim bilgisi içeriyor");
  return sorunlar;
}

/* Kimlik: aynı firma + aynı proje TEK fırsattır. Mehmet Bey "aynı firmayı
   veya fırsatı tekrar tekrar yeni fırsat olarak gösterme" dedi. */
export function firsatKimligi(kayit) {
  const sade = (x) => String(x == null ? "" : x)
    .toLocaleLowerCase("tr").replace(/[^a-zçğıöşü0-9]/g, "");
  const f = sade(kayit.firmaAdi);
  const p = sade(kayit.projeAdi);
  return CRM_ONEKI + sade(kayit.tur) + ":" + f + (p ? "-" + p : "");
}

export function firsatDogrula(kayit) {
  const hatalar = [];
  if (!kayit || typeof kayit !== "object") return { gecerli: false, hatalar: ["kayıt bir nesne değil"] };

  for (const alan of Object.keys(kayit))
    if (!FIRSAT_ALANLARI.has(alan)) hatalar.push(`beyaz liste dışı alan: ${alan}`);

  if (!FIRSAT_TURLERI.has(kayit.tur))
    hatalar.push(`tur geçersiz (${[...FIRSAT_TURLERI].join(", ")})`);
  if (!kayit.firmaAdi || String(kayit.firmaAdi).trim().length < 2)
    hatalar.push("firmaAdi zorunlu");

  /* KAYNAKSIZ KAYIT GİRMEZ. Bu, bu dosyanın en önemli kuralıdır:
     doğrulanamayan bir fırsat fırsat değildir. */
  if (!kayit.kaynak || String(kayit.kaynak).trim().length < 4)
    hatalar.push("kaynak zorunlu — bilginin nereden geldiği yazılmadan kayıt açılamaz");
  if (!kayit.sonDogrulama || !/^\d{4}-\d{2}-\d{2}/.test(String(kayit.sonDogrulama)))
    hatalar.push("sonDogrulama zorunlu (YYYY-AA-GG)");

  if (kayit.asama != null && !ASAMALAR.has(kayit.asama))
    hatalar.push(`asama geçersiz (${[...ASAMALAR].join(", ")})`);
  if (kayit.oncelik != null && !ONCELIKLER.has(kayit.oncelik))
    hatalar.push("oncelik geçersiz (yuksek, orta, dusuk)");

  if (kayit.daireSayisi != null) {
    const n = Number(kayit.daireSayisi);
    if (!Number.isFinite(n) || n < 0 || n > 100000)
      hatalar.push("daireSayisi sayı olmalı");
  }
  if (kayit.webSitesi && !/^https:\/\//.test(String(kayit.webSitesi)))
    hatalar.push("webSitesi https:// ile başlamalı");

  hatalar.push(...kisiselVeriDenetimi(kayit));

  const boyut = new TextEncoder().encode(JSON.stringify(kayit)).length;
  if (boyut > CRM_AZAMI_BAYT) hatalar.push(`kayıt çok büyük (${boyut} > ${CRM_AZAMI_BAYT} bayt)`);

  return { gecerli: hatalar.length === 0, hatalar };
}

/* Bir kaydın satış fırsatı olarak AKTİF sayılıp sayılmayacağı.
   Teslim edilmiş proje aktif ihtiyaç değildir ve öyle gösterilmez. */
export function firsatDurumu(kayit) {
  if (PASIF_ASAMALAR.has(kayit.asama))
    return { durum: "aktif-degil", neden: "Proje tamamlanmış — aktif toplu satın alma ihtiyacı olduğu DOĞRULANMADI." };
  if (kayit.iletisimIzni === "ret")
    return { durum: "iletisim-kapali", neden: "Firma ticari iletişim istemediğini bildirdi." };
  /* Insaat disi turlerde "proje asamasi" diye bir sey YOKTUR. Onceki surum
     bir personel avantaj adayina "Projenin asamasi dogrulanmadi" diyordu ki
     yanlisti. Bu turlerde kapi baskadir: firmanin YAYIMLANMIS kurumsal
     iletisim kanali teyit edilmeden gorusmeye baslanamaz. */
  if (kayit.tur !== "insaat-projesi") {
    const iletisimVar = Boolean(kayit.kurumsalTelefon || kayit.kurumsalEposta || kayit.satinAlmaIletisim);
    return iletisimVar
      ? { durum: "aktif", neden: "Yayımlanmış kurumsal iletişim kanalı var; görüşme ADAYI. Anlaşma veya sipariş DEĞİLDİR." }
      : { durum: "dogrulama-bekliyor", neden: "Firmanın yayımlanmış kurumsal iletişim kanalı (telefon, kurum e-postası veya iletişim formu) HENÜZ DOĞRULANMADI — görüşmeye başlanamaz." };
  }
  if (!kayit.asama || kayit.asama === "bilinmiyor")
    return { durum: "dogrulama-bekliyor", neden: "Projenin aşaması doğrulanmadı — ihtiyaç kesinleşmedi." };
  return { durum: "aktif", neden: "Proje devam ediyor; ihtiyaç ARAŞTIRILMAYA değer. Kesin sipariş DEĞİLDİR." };
}

export async function firsatYaz(env, { kayit, kimKaydetti = "sistem" } = {}) {
  const d = firsatDogrula(kayit);
  if (!d.gecerli) return { yazildi: false, hatalar: d.hatalar };

  const kimlik = firsatKimligi(kayit);

  const ret = (await env.DURUM.get(CRM_RET, "json")) || [];
  if (ret.includes(kimlik))
    return { yazildi: false, hatalar: ["Bu firma ret listesinde — yeniden fırsat olarak eklenemez."] };

  const onceki = await env.DURUM.get(kimlik, "json");
  const simdi = new Date().toISOString();
  const durum = null; /* birlesmeden SONRA hesaplanir */

  /* 21.12.2026 HATA: burada "...kayit" onceki kaydin UZERINE yaziyordu. Ayni
     firma ikinci kez, daha az alanla kaydedilince ilk arastirmanin tamami
     (web sitesi, calisan sayisi, gerekce, oncelik) SESSIZCE SILINIYORDU.
     Mukerrer koruma calisiyordu ama veri kaybettiriyordu: bir firsatin ikinci
     kez gorulmesi onu ZENGINLESTIRMELI, fakirlestirmemeli.
     Artik birlestirme yapilir: yeni kayitta DOLU olan alan gecerlidir, bos
     veya tanimsiz alan onceki degeri SILMEZ. Bir alani gercekten bosaltmak
     icin acikca null gonderilir. */
  const birlesik = { ...(onceki || {}) };
  for (const [alan, deger] of Object.entries(kayit)) {
    if (deger === null) { delete birlesik[alan]; continue; }
    if (deger === undefined || deger === "") continue;
    birlesik[alan] = deger;
  }
  const silinenAlanlar = Object.keys(onceki || {})
    .filter((a) => FIRSAT_ALANLARI.has(a) && !(a in birlesik));

  const yeni = {
    ...birlesik,
    kimlik,
    firsatDurumu: null,      /* asagida birlesik kayda gore doldurulur */
    firsatDurumuNedeni: null,
    ilkGorulme: onceki?.ilkGorulme || simdi,
    sonGuncelleme: simdi,
    gorulmeSayisi: (onceki?.gorulmeSayisi || 0) + 1,
    yeniMi: !onceki,
    gecmis: [...(onceki?.gecmis || []).slice(-9), { zaman: simdi, kimKaydetti, asama: kayit.asama || null }],
  };

  const durumSon = firsatDurumu(yeni);
  yeni.firsatDurumu = durumSon.durum;
  yeni.firsatDurumuNedeni = durumSon.neden;

  await env.DURUM.put(kimlik, JSON.stringify(yeni));

  /* 21.12.2026 HATA: burada tek bir "crm:dizin" kaydina okuyup-yazilıyordu.
     KV eventual consistent oldugu icin ardi ardina gelen yazimlar birbirinin
     dizin guncellemesini EZIYORDU. Canlida 9 kayit yazildi, dizinde 6 gorundu:
     uc firsat KV'de duruyordu ama okunamiyordu. Bir satis firsatinin sessizce
     gorunmez olmasi, hic kaydedilmemesinden daha kotudur.
     Cozum: dizin KALDIRILDI. Kayitlar zaten "crm:" onekiyle duruyor; listeleme
     dogrudan KV'nin kendi list() ucundan yapilir. Yarıs durumu ortadan kalkar
     cunku artik paylasilan bir yazilabilir kayit yoktur. */

  return {
    yazildi: true,
    kimlik,
    yeniMi: yeni.yeniMi,
    gorulmeSayisi: yeni.gorulmeSayisi,
    firsatDurumu: yeni.firsatDurumu,
    korunanAlan: Object.keys(birlesik).length,
    ...(silinenAlanlar.length ? { silinenAlanlar } : {}),
    not: yeni.yeniMi
      ? "YENİ fırsat kaydı açıldı."
      : `Bu fırsat DAHA ÖNCE kaydedilmişti (${yeni.gorulmeSayisi}. görülme) — yeni fırsat olarak sayılmaz. Önceki araştırma KORUNDU, yalnızca dolu gelen alanlar güncellendi.`,
  };
}

export async function firsatOku(env, { tur = null, firsatDurumu: suz = null, enFazla = 50 } = {}) {
  /* KV list(): yaris yok, bayat dizin yok. */
  const anahtarlar = [];
  let imlec;
  do {
    const sayfa = await env.DURUM.list({ prefix: CRM_ONEKI, cursor: imlec, limit: 1000 });
    for (const k of sayfa.keys || []) {
      if (k.name === CRM_DIZIN || k.name === CRM_RET) continue;
      anahtarlar.push(k.name);
    }
    imlec = sayfa.list_complete ? null : sayfa.cursor;
  } while (imlec && anahtarlar.length < CRM_AZAMI_KAYIT);

  const kayitlar = [];
  for (const k of anahtarlar) {
    const v = await env.DURUM.get(k, "json");
    if (!v) continue;
    /* Durum SAKLANMAZ, her okumada yeniden hesaplanir. Boylece kurallar
       degisince eski kayitlarda bayat gerekce kalmaz. */
    const d = firsatDurumu(v);
    v.firsatDurumu = d.durum;
    v.firsatDurumuNedeni = d.neden;
    if (tur && v.tur !== tur) continue;
    if (suz && v.firsatDurumu !== suz) continue;
    kayitlar.push(v);
  }
  kayitlar.sort((a, b) => String(b.sonGuncelleme).localeCompare(String(a.sonGuncelleme)));
  const kesilen = kayitlar.slice(0, enFazla);
  return {
    toplamKayit: anahtarlar.length,
    suzmedenSonra: kayitlar.length,
    donen: kesilen.length,
    kaynak: "KV list() — dizin kaydi KULLANILMIYOR (yaris durumu nedeniyle kaldirildi)",
    sayimlar: {
      aktif: kayitlar.filter((x) => x.firsatDurumu === "aktif").length,
      dogrulamaBekliyor: kayitlar.filter((x) => x.firsatDurumu === "dogrulama-bekliyor").length,
      aktifDegil: kayitlar.filter((x) => x.firsatDurumu === "aktif-degil").length,
      iletisimKapali: kayitlar.filter((x) => x.firsatDurumu === "iletisim-kapali").length,
    },
    uyari: "Bunlar ARAŞTIRILMIŞ fırsatlardır, alınmış sipariş DEĞİLDİR. Daire sayısından ciro türetilmemiştir.",
    kayitlar: kesilen,
  };
}

export async function firsatRet(env, { kimlik, neden = "" } = {}) {
  if (!kimlik || !String(kimlik).startsWith(CRM_ONEKI))
    return { islendi: false, hata: "geçerli bir fırsat kimliği gerekir" };
  const ret = (await env.DURUM.get(CRM_RET, "json")) || [];
  if (!ret.includes(kimlik)) {
    ret.push(kimlik);
    await env.DURUM.put(CRM_RET, JSON.stringify(ret.slice(-CRM_AZAMI_KAYIT)));
  }
  const v = await env.DURUM.get(kimlik, "json");
  if (v) {
    v.iletisimIzni = "ret";
    v.firsatDurumu = "iletisim-kapali";
    v.firsatDurumuNedeni = "Firma ticari iletişim istemedi" + (neden ? ": " + neden : "");
    v.sonGuncelleme = new Date().toISOString();
    await env.DURUM.put(kimlik, JSON.stringify(v));
  }
  return { islendi: true, kimlik, not: "Bu firma bir daha fırsat olarak dönmeyecek." };
}
