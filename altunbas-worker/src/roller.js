/**
 * KULLANICI ROLLERİ VE SUNUCU TARAFI YETKİLENDİRME
 *
 * Mehmet Bey'in şartı: "Yetkilendirme sadece arayüzde düğme gizleyerek değil,
 * sunucu tarafında uygulanmalı. Her kullanıcının kendi hesabı olmalı.
 * Kimlik bilgileri paylaşılmamalı."
 *
 * TASARIM İLKESİ — "kapalı doğar":
 * Rolü bilinmeyen kullanıcının yetkisi YOKTUR. Varsayılan rol diye bir şey yok.
 * Yeni bir uç eklendiğinde yetki beyan edilmemişse erişim REDDEDİLİR; yani
 * unutmak güvenli tarafa düşer.
 *
 * KİMLİK NEREDEN GELİR:
 * Cloudflare Access doğrulanmış e-postayı JWT içinde verir. Rol eşleşmesi
 * KV'de "rol/<eposta>" anahtarında durur — kodda gömülü e-posta YOKTUR,
 * böylece personel değişiminde dağıtım gerekmez.
 */

/** Tüm yetkiler. Yeni yetki buraya eklenmeden kullanılamaz. */
export const YETKILER = {
  "ozet.oku": "Genel bakış ekranı: günün sipariş ve ciro özeti",
  "siparis.oku": "Sipariş listesi ve kargo durumu",
  "finans.oku": "Ciro, komisyon, katkı payı ve mutabakat",
  "rapor.oku": "Gün sonu ve haftalık raporlar",
  "stok.oku": "Stok ve kritik stok uyarıları",
  "buybox.oku": "Rakip fiyat ve buybox analizi",
  "gorev.ver": "Departmanlara görev atama",
  "icerik.onayla": "Grafik, video ve sosyal medya içeriklerini onaylama",
  "bildirim.oku": "Bildirim geçmişi",
  "sistem.oku": "Sistem durumu, hata kayıtları, altyapı sağlığı",
  "sistem.ayar": "Teknik ayar değişikliği",
  "altyapi.yaz": "Üretim arşivine yazma, dağıtım, bağlama değişikliği",
  "onizleme.gor": "Geliştirilmekte olan tasarımların önizlemesi (ör. yeni 3D ofis)",
  "tasarim.onayla": "Geliştirilen tasarımı görsel olarak onaylayıp üretime geçirme",
  "gelistirme.gor": "Teknik geliştirme ortamı: test ekranları, araçlar, hata kayıtları",
};

/**
 * ROL TANIMLARI.
 * Her rol YALNIZCA burada yazan yetkilere sahiptir. Miras veya "üst rol" yoktur:
 * bir rolün neye eriştiği tek bir satıra bakarak görülür.
 */
export const ROLLER = {
  yonetici: {
    ad: "Şirket Yöneticisi",
    aciklama: "Satış, operasyon, finans ve departman raporlarını görür. "
      + "Yalnızca ONAYLANMIŞ üretim sürümünü görür; geliştirilmekte olan tasarımları görmez.",
    yetkiler: [
      "ozet.oku", "siparis.oku", "finans.oku", "rapor.oku",
      "stok.oku", "buybox.oku", "bildirim.oku",
    ],
  },
  eticaret: {
    ad: "E-ticaret Müdürü",
    aciklama: "Yöneticinin gördüklerine ek olarak görev verir ve içerik onaylar.",
    yetkiler: [
      "ozet.oku", "siparis.oku", "finans.oku", "rapor.oku",
      "stok.oku", "buybox.oku", "bildirim.oku",
      "gorev.ver", "icerik.onayla", "sistem.oku",
      // Mehmet Bey 19.12.2026: geliştirilen 3D ofisi önizleme ve görsel onay
      // yetkisi e-ticaret müdürünün. Teknik test ekranları ise ona kapalı.
      "onizleme.gor", "tasarim.onayla",
    ],
  },
  teknik: {
    ad: "Teknik Yönetici",
    aciklama: "Altyapı ve teknik geliştirme ortamı. Finans verisine erişimi YOKTUR. "
      + "Tasarımı görsel olarak ONAYLAYAMAZ; onay e-ticaret müdürünündür.",
    yetkiler: [
      "ozet.oku", "siparis.oku", "stok.oku", "bildirim.oku",
      "sistem.oku", "sistem.ayar", "altyapi.yaz",
      "onizleme.gor", "gelistirme.gor",
    ],
  },
};

/**
 * Teknik yöneticinin finans yetkisi bilerek YOKTUR.
 * Altyapıyı yöneten kişinin ciro ve kâr verisini görmesi gerekmez;
 * en az yetki ilkesi. Gerekirse Mehmet Bey ayrıca "eticaret" rolü verir.
 */

/** Her ekranın gerektirdiği yetki. Beyan edilmemiş ekran AÇILMAZ. */
export const EKRAN_YETKILERI = {
  "genel-bakis": "ozet.oku",
  "siparisler": "siparis.oku",
  "raporlar": "rapor.oku",
  "finans": "finans.oku",
  "stok": "stok.oku",
  "buybox": "buybox.oku",
  "bildirimler": "bildirim.oku",
  "gorev-merkezi": "gorev.ver",
  "onay-merkezi": "icerik.onayla",
  "sistem": "sistem.oku",
  // Üretim 3D ofisi: onaylanmış sürüm, herkese açık.
  "ofis3d": "ozet.oku",
  // Geliştirilen 3D ofis önizlemesi: e-ticaret müdürü + teknik yönetici.
  // Şirket yöneticileri BURAYI GÖRMEZ — yalnızca onaylanmış üretim sürümünü görür.
  "ofis3d-onizleme": "onizleme.gor",
  "tasarim-onay": "tasarim.onayla",
  // Teknik geliştirme ekranları: yalnızca teknik yönetici.
  "test-ekrani": "gelistirme.gor",
  "hata-kayitlari": "gelistirme.gor",
};

export class YetkiRed extends Error {
  constructor(kod, mesaj) { super(mesaj); this.kod = kod; }
}

/**
 * Doğrulanmış e-postadan rolü bulur.
 * Rol KV'de durur; kodda gömülü e-posta listesi YOKTUR.
 * Kayıt yoksa rol YOKTUR — erişim reddedilir (kapalı doğar).
 */
export async function rolBul(env, eposta) {
  if (!eposta || typeof eposta !== "string") {
    return { rol: null, sebep: "Kimlik doğrulanmadı." };
  }
  if (!env.DURUM) {
    return { rol: null, sebep: "Rol defteri okunamadı." };
  }
  const anahtar = "rol/" + eposta.trim().toLowerCase();
  let kayit;
  try {
    kayit = await env.DURUM.get(anahtar, "json");
  } catch {
    return { rol: null, sebep: "Rol defteri okunamadı." };
  }
  if (!kayit) {
    /* ---- TEK SEFERLİK İLK KURULUM ----
       Henüz HİÇ rol kaydı yoksa, Access'ten geçen ilk kişi e-ticaret müdürü
       olarak kaydedilir. Gerekçe: Access politikası zaten yalnızca Mehmet Bey'in
       adresine açıktır, yani buraya ulaşan kişi odur.

       Bu kapı KENDİNİ KAPATIR: ilk kayıt yazıldıktan sonra "hiç kayıt yok"
       koşulu bir daha sağlanmaz ve sonraki kullanıcılar rol kaydı olmadan
       giremez. Verilen rol "eticaret"tir; altyapıya yazma yetkisi olan
       "teknik" rolü bu yolla ASLA verilmez. E-postalar koda gömülmez. */
    const ilk = await ilkKurulumMu(env);
    if (ilk) {
      const yeni = {
        rol: "eticaret", ad: null,
        kaynak: "ilk-kurulum",
        olusturma: new Date().toISOString(),
        not: "Access'ten geçen ilk kullanıcı. Rolü değiştirmek için bu kaydı güncelleyin.",
      };
      try {
        await env.DURUM.put(anahtar, JSON.stringify(yeni));
      } catch {
        return { rol: null, sebep: "İlk kurulum kaydı yazılamadı." };
      }
      return { rol: "eticaret", ad: null, ilkKurulum: true };
    }
    return { rol: null, sebep: "Bu hesap için tanımlı rol yok. Yöneticinizden erişim isteyin." };
  }
  if (kayit.durum === "askida") {
    return { rol: null, sebep: "Hesap askıya alınmış." };
  }
  if (!Object.prototype.hasOwnProperty.call(ROLLER, kayit.rol)) {
    // Tanınmayan rol adı = yetki yok. Sessizce "yönetici" sayma.
    return { rol: null, sebep: "Tanımsız rol." };
  }
  return { rol: kayit.rol, ad: kayit.ad || null };
}

/**
 * Hiç rol kaydı var mı? İlk kurulum kapısı yalnızca HİÇ YOKKEN açıktır.
 * Tek bir kayıt bile varsa false döner ve kapı bir daha açılmaz.
 */
export async function ilkKurulumMu(env) {
  if (!env.DURUM || typeof env.DURUM.list !== "function") return false;
  try {
    const liste = await env.DURUM.list({ prefix: "rol/", limit: 1 });
    return !!liste && Array.isArray(liste.keys) && liste.keys.length === 0;
  } catch {
    return false;   /* Okunamıyorsa KAPALI düş: yetki verme. */
  }
}

/** Rolün bir yetkisi var mı? */
export function yetkisiVar(rol, yetki) {
  if (!rol || !Object.prototype.hasOwnProperty.call(ROLLER, rol)) return false;
  if (!Object.prototype.hasOwnProperty.call(YETKILER, yetki)) return false;
  return ROLLER[rol].yetkiler.includes(yetki);
}

/** Ekrana erişim denetimi. Beyan edilmemiş ekran reddedilir. */
export function ekranaErisebilir(rol, ekran) {
  const gerekli = Object.prototype.hasOwnProperty.call(EKRAN_YETKILERI, ekran)
    ? EKRAN_YETKILERI[ekran] : null;
  if (!gerekli) return false;
  return yetkisiVar(rol, gerekli);
}

/** Rolün görebileceği ekranların listesi — arayüzü kurmak için. */
export function ekranListesi(rol) {
  return Object.keys(EKRAN_YETKILERI).filter((e) => ekranaErisebilir(rol, e));
}

/**
 * VERİYİ ROLE GÖRE SÜZ.
 * Arayüzde alan gizlemek yetmez: yetkisi olmayan alan yanıta HİÇ KONMAZ.
 * Böylece ağ trafiğini izleyen biri bile veriyi göremez.
 */
export function veriyiSuz(rol, tamVeri) {
  const cikti = {};
  const alanYetkileri = {
    ozet: "ozet.oku",
    siparisler: "siparis.oku",
    finans: "finans.oku",
    raporlar: "rapor.oku",
    stok: "stok.oku",
    buybox: "buybox.oku",
    bildirimler: "bildirim.oku",
    sistem: "sistem.oku",
    hatalar: "gelistirme.gor",
    onizlemeler: "onizleme.gor",
  };
  for (const [alan, yetki] of Object.entries(alanYetkileri)) {
    if (Object.prototype.hasOwnProperty.call(tamVeri, alan) && yetkisiVar(rol, yetki)) {
      cikti[alan] = tamVeri[alan];
    }
  }
  return cikti;
}

/**
 * Bir işlemi yapmadan önceki kapı. Yetki yoksa YetkiRed fırlatır.
 * Her yazma işleminin başında çağrılır.
 */
export function yetkiZorunlu(rol, yetki) {
  if (!yetkisiVar(rol, yetki)) {
    throw new YetkiRed(403, "Bu işlem için yetkiniz yok.");
  }
}

/** Arayüzün kuracağı menüyü döndürür — teknik terim içermez. */
export function kullaniciProfili(rol, ad) {
  if (!rol || !ROLLER[rol]) {
    return { girisVar: false, ekranlar: [], yetkiler: [] };
  }
  return {
    girisVar: true,
    ad: ad || null,
    rolAdi: ROLLER[rol].ad,
    rolAciklamasi: ROLLER[rol].aciklama,
    ekranlar: ekranListesi(rol),
    yetkiler: [...ROLLER[rol].yetkiler],
    // Rol kodunu da veriyoruz ama arayüz BUNA GÖRE karar VERMEZ:
    // her istek sunucuda yeniden denetlenir.
    rol,
  };
}
