/* Mobil "Buybox bizde" özeti. Kayan dilim ölçümlerini mevcut `durum`
 * belgesinde barkod -> [sıra, ölçüm saniyesi] olarak biriktirir.
 * Ek KV okuması veya yazması YOKTUR; pazaryerine istek YOKTUR. */
export const BB_OZET_TAZELIK_SN = 3 * 3600;

export function buyboxHaritaGuncelle(onceki, { satirlar, dilim, katalog, simdi = Date.now() }) {
  const sn = Math.floor(simdi / 1000), taranan = new Set(dilim);
  /* Katalogdan düşen ve bu dilimde yeniden sorulan barkodların eski değeri atılır:
     yanıt gelmediyse eski sıra "güncel" sayılmaz. */
  const yeni = Object.fromEntries(Object.entries(onceki || {})
    .filter(([k]) => Object.hasOwn(katalog, k) && !taranan.has(k)));
  for (const s of satirlar)
    if (Number.isInteger(s.sira) && s.sira >= 1) yeni[s.barkod] = [s.sira, sn];
  return yeni;
}

export function buyboxOzeti(harita, toplam, simdi = Date.now()) {
  const sn = Math.floor(simdi / 1000);
  const taze = Object.values(harita || {}).filter(([, z]) => sn - z >= 0 && sn - z < BB_OZET_TAZELIK_SN);
  return {
    buyboxBizde: taze.length ? taze.filter(([s]) => s === 1).length : null,
    buyboxOlculen: taze.length,
    buyboxToplam: Number.isInteger(toplam) ? toplam : null,
  };
}
