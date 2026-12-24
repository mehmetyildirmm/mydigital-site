import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { ANAHTAR, birlestir, bloklariAyristir, sepette365Urunler } from "../src/sepette365.js";
import { urun, xml } from "./sepette365-ornek.mjs";

const ADRES = "https://example.invalid/gizli-besleme?anahtar=SIRDEGER123";
const T = Date.parse("2026-12-24T09:00:00Z");
function ortam(urunler, { sonKontrol = T, hata } = {}) {
  const m = new Map(), yazim = [];
  if (urunler) {
    m.set(ANAHTAR.katalog, JSON.stringify({ degisti: T, ...birlestir(bloklariAyristir(xml(urunler)), null) }));
    m.set(ANAHTAR.durum, JSON.stringify({ sonKontrol, hata }));
  }
  return { yazim, env: { MCP_TOKEN: "deneme-jetonu", SEPETTE365_XML_URL: ADRES, DURUM: {
    async get(k, t) { const v = m.get(k); return v ? (t === "json" ? JSON.parse(v) : v) : null; },
    async put(k) { yazim.push(k); }, async list() { return { keys: [] }; } } } };
}
const ornek = () => [
  urun(1, { category: "Çeyiz Setleri", quantity: 2 }), urun(2, { category: "Çeyiz Setleri", quantity: 0 }),
  urun(3, { category: "Buzdolabı", price: "x", url: "javascript:alert(1)" }),
  urun(4, { category: "Buzdolabı", active: 0 }), urun(5, { category: "Halı", quantity: "?" , barcode: "0000001" }),
  urun(6, { name: "A &lt;img src=x onerror=alert(1)&gt; B", url: ADRES }),
];
const oku = (e, a) => sepette365Urunler(e.env, a, T);

test("alan listesi sabit; maliyet, gorsel, XML adresi ve sir yok; KV yazimi yok", async () => {
  const e = ortam(ornek());
  const r = await oku(e, {});
  assert.deepEqual(Object.keys(r.urunler[0]).sort(), ["ad", "aktif", "barkod", "barkodCakisiyor", "fiyatTL", "grup", "kategori", "marka", "model", "stok", "url"].concat().sort());
  const metin = JSON.stringify(r);
  assert.doesNotMatch(metin, /SIRDEGER123|gizli-besleme|listPrice|200\.00|maliyet|\.jpg|<|javascript:/);
  assert.equal(r.toplam, 6);
  assert.equal(r.fizikselMagazaStogu, false);
  assert.deepEqual(e.yazim, []);
});

test("suzgecler: ceyiz seti ayri, aktif, stok, arama, cakisan barkod", async () => {
  const e = ortam(ornek());
  const set = await oku(e, { grup: "ceyizSetleri", aktif: "aktif", stok: "stoklu" });
  assert.equal(set.toplam, 1);
  assert.equal(set.urunler[0].fiyatTL, 150.5);
  assert.equal((await oku(e, { grup: "buzdolabi" })).toplam, 2);
  assert.equal((await oku(e, { aktif: "pasif" })).toplam, 1);
  assert.equal((await oku(e, { stok: "bilinmiyor" })).toplam, 1);
  assert.equal((await oku(e, { ara: "kod-3" })).toplam, 1);
  assert.equal((await oku(e, { ara: "ÖRNEK ürün" })).toplam, 5);
  for (const ara of ["örnek ürün iğşİ".slice(0, 10), "ORNEK URUN IGS", "ÖRNEK ÜRÜN İĞŞ"]) assert.equal((await oku(e, { ara })).toplam, 5, ara);
  const c = await oku(e, { ara: "0000001" });
  assert.equal(c.toplam, 2);
  assert.ok(c.urunler.every((u) => u.barkodCakisiyor));
  const b = await oku(e, { grup: "buzdolabi" });
  assert.equal(b.eksik.fiyat, 1);
  assert.equal(b.eksik.url, 1);
});

test("sayfalama ve sinir: en fazla 50, asan sayfa bos ama toplam gercek", async () => {
  const e = ortam(Array.from({ length: 120 }, (_, i) => urun(i)));
  const bir = await oku(e, {});
  assert.equal(bir.urunler.length, 50);
  assert.equal(bir.sayfaSayisi, 3);
  assert.equal((await oku(e, { sayfa: 3 })).urunler.length, 20);
  const yok = await oku(e, { sayfa: 9 });
  assert.deepEqual([yok.urunler.length, yok.toplam], [0, 120]);
  const adlar = new Set();
  for (let s = 1; s <= 3; s++) for (const u of (await oku(e, { sayfa: s })).urunler) adlar.add(u.model);
  assert.equal(adlar.size, 120);
});

test("gecersiz giris reddedilir", async () => {
  const e = ortam(ornek());
  for (const a of [{ boyut: 51 }, { boyut: 0 }, { sayfa: 0 }, { sayfa: 1.5 }, { sayfa: "2" }, { grup: "yok" }, { grup: "__proto__" },
    { aktif: 1 }, { stok: "var" }, { ara: 5 }, { ara: "x".repeat(61) }, { maliyet: true }, [], null])
    assert.equal((await oku(e, a)).hata, "gecersiz-girdi", JSON.stringify(a));
});

test("bos, eskimis ve bozuk kayit", async () => {
  assert.deepEqual(await oku(ortam(null), {}), { bagli: false, hata: "katalog-yok" });
  const eski = await oku(ortam(ornek(), { sonKontrol: T - 20 * 3600e3, hata: "http-500" }), {});
  assert.deepEqual([eski.bagli, eski.bayat, eski.hata, eski.toplam], [true, true, "http-500", 6]);
  const bozuk = ortam(ornek());
  bozuk.env.DURUM.get = async () => { throw new Error("x " + ADRES); };
  assert.deepEqual(await oku(bozuk, {}), { bagli: false, hata: "katalog-okunamadi" });
});

test("MCP: jetonsuz 401 ve veri yok; jetonla calisir; acik rota yok", async () => {
  const e = ortam(ornek());
  const istek = (yol, baslik = {}) => new Request("https://w.example" + yol, { method: "POST", headers: { "content-type": "application/json", ...baslik },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "sepette365_urunler", arguments: {} } }) });
  for (const yol of ["/mcp", "/sepette365_urunler", "/urunler"]) {
    const r = await worker.fetch(istek(yol), e.env, { waitUntil() {} });
    assert.equal(r.status, 401);
    assert.doesNotMatch(await r.text(), /Örnek/);
  }
  const r = await worker.fetch(istek("/mcp", { authorization: "Bearer deneme-jetonu" }), e.env, { waitUntil() {} });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse((await r.json()).result.content[0].text).toplam, 6);
});
