/* TAMAMEN SENTETİK örnek veri. Gerçek ürün, fiyat veya adres içermez. */
export const urun = (i, { aciklama = "<p>deneme</p>", ...ek } = {}) => {
  const a = { id: "S" + i, url: "https://example.invalid/urun/" + i, productCode: "KOD-" + i, barcode: "000000" + i,
    category: "Deneme", active: 1, brand: "Sentetik", name: "Örnek Ürün İĞŞ " + i, image1: "https://example.invalid/g/" + i + ".jpg",
    listPrice: "200.00", price: "150.50", currency: "TRY", quantity: 3, ...ek };
  return "<product>" + Object.entries(a).map(([k, v]) => `<${k}>${v}</${k}>`).join("")
    + "<in_discount>1</in_discount><description><![CDATA[" + aciklama + "]]></description>"
    + "<attributes><attribute><id>999</id></attribute></attributes></product>";
};
export const xml = (urunler) => `<?xml version="1.0" encoding="UTF-8"?>\n<products>\n${urunler.join("\n")}\n</products>\n`;
