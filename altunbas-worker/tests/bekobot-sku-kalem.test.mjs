import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { uaKodAnahtari, uaKodSec, uaModelSatis, uaHbKalemleri, uaUrunAra } from "../src/urun-arama.js";
import { bekobotCevapla, hbHaritasi } from "../src/bekobot-mobil.js";
import { ekDenetle } from "../src/kopru.js";

/* Sentetik kayitlar (denetim bulgusu: AB-123 ve AB123 tek anahtara iniyordu). */
const katalog = { zaman: new Date().toISOString(), urun: {
  "1111111111111": { ad: "Sentetik A", stokKodu: "AB-123", fiyat: 100, komisyon: 9 },
  "2222222222222": { ad: "Sentetik B", stokKodu: "AB123", fiyat: 200, komisyon: 9 },
  "3333333333333": { ad: "960310 G NO FROST BUZDOLABI", stokKodu: "9250000241", model: "960310 G", fiyat: 28599, komisyon: 12 },
  "4444444444444": { ad: "BEKO B 100 B Bulaşık Makinesi", stokKodu: "7695110277", model: "BEKO B 100 B", fiyat: 22199, komisyon: 9 },
} };
const ek = { hb: { veri: "AB-123:10:20000;AB123:15:30000;7695110277:12:23000", okunma: new Date().toISOString() } };
const sor = (s, x = {}) => bekobotCevapla(s, { katalog, ek, ozet: {}, durum: {}, ...x });
const metin = (c) => c.satirlar.join("\n");

test("farkli iki SKU ayri anahtar alir", () => {
  const m = hbHaritasi(ek), A = uaKodAnahtari(["AB-123", "AB123"]);
  assert.equal(m.get(A("AB-123")).fiyat, 20000);
  assert.equal(m.get(A("AB123")).fiyat, 30000);
});
test("birebir kod yalniz kendi fiyat ve oraniyla hesaplanir", async () => {
  const a = metin(await sor("AB-123 komisyon sonrası")), b = metin(await sor("AB123 komisyon sonrası"));
  assert.match(a, /20\.000,00 ₺ − %10/); assert.doesNotMatch(a, /30\.000/);
  assert.match(b, /30\.000,00 ₺ − %15/); assert.doesNotMatch(b, /20\.000/);
});
test("belirsiz yazimda hesap yapilmaz", async () => {
  for (const s of ["AB 123 komisyon sonrası", "AB.123 kaç adet sattık"]) {
    const c = await sor(s);
    assert.match(c.baslik, /belirsiz/i, s); assert.doesNotMatch(metin(c), /₺/, s);
  }
});
test("cakisma yoksa noktalama farki yine eslesir", () => {
  const A = uaKodAnahtari(["CD-55555"]);
  assert.equal(A("CD55555"), A("CD-55555"));
  assert.equal(uaKodSec([{ stokKodu: "CD-55555" }], "CD55555").liste.length, 1);
});
test("960310 G ve 7695110277 regresyonu", async () => {
  assert.match(metin(await sor("960310 G komisyon sonrası")), /28\.599,00 ₺ − %12/);
  const c = metin(await sor("7695110277 komisyon sonrası"));
  assert.match(c, /22\.199,00 ₺ − %9/); assert.match(c, /23\.000,00 ₺ − %12/);
});
test("model yazilinca tekil urun set ile birlikte gelir; barkod yalniz kendisini getirir", () => {
  const L = [{ ad: "BM 4144 OK+7030 MB Seti", model: "BM 4144 OK", stokKodu: "SET1", barkod: "9999999999999" },
    { ad: "BEKO BM 4144 OK Bulaşık Makinesi", model: "7630910277", stokKodu: "7630910277", barkod: "8888888888888" }];
  assert.deepEqual(uaUrunAra(L, "BM 4144 OK komisyon").liste.map((r) => r.stokKodu), ["7630910277", "SET1"]);
  assert.deepEqual(uaUrunAra(L, "9999999999999 komisyon").liste.map((r) => r.stokKodu), ["SET1"]);
});
const cok = { gun: "2026-12-22", kod: "K1AAAAAA", adet: 3, indirimli: 900, indirim: 0, talep: false };
const kalemli = { ...cok, kalemler: [{ kod: "K1AAAAAA", adet: 1, brut: 100 }, { kod: "K2BBBBBB", adet: 2, brut: 800 }] };
test("cok kalemli HB: her kalem kendi adet ve tutariyla", () => {
  const hb = uaHbKalemleri(kalemli);
  const c = uaModelSatis({ soru: "K2BBBBBB kaç adet sattık", urunler: [], ty: [], hb, bugun: "2026-12-27", kapsam: { ty: null, hb: { bas: "2026-12-01", bit: "2026-12-27" } } });
  assert.match(c.satirlar.join("\n"), /Hepsiburada: 2 adet · 800,00/);
});
test("kalem ayrintisi olmayan cok adetli siparis ilk SKU'ya yazilmaz", () => {
  const c = uaModelSatis({ soru: "K1AAAAAA kaç adet sattık", urunler: [], ty: [], hb: uaHbKalemleri(cok), bugun: "2026-12-27", kapsam: { ty: null, hb: { bas: "2026-12-01", bit: "2026-12-27" } } });
  assert.doesNotMatch(c.satirlar.join("\n"), /Hepsiburada: 3 adet|900,00/);
  assert.match(c.satirlar.join("\n"), /1 çok adetli sipariş hiçbir modele yazılmadı/);
  assert.equal(uaHbKalemleri({ ...cok, adet: 1 })[0].coklu, false);
});
test("yalniz HB ilani Sepette365 adini birebir modelden alir", async () => {
  const c = await sor("7000000001 komisyon sonrası", { ek: { hb: { veri: "7000000001:10:1000", okunma: new Date().toISOString() } }, sepetUrunler: [{ model: "7000000001", ad: "Katalog Adı", barkod: "1" }] });
  assert.match(metin(c), /Katalog Adı/);
});
test("kopru betigi masaustu ile ayni kalem kuralini uygular ve blok kabul edilir", async () => {
  const d = mkdtempSync(join(tmpdir(), "ek-"));
  writeFileSync(join(d, "hb"), JSON.stringify({ id: "guncel", data: { bas: "2026-12-01", bit: "2026-12-27", okunma: "2026-12-27T09:00:00+03:00", siparisler: [
    { no: "1", ...kalemli }, { no: "2", ...cok, gun: "2026-12-23" }] } }));
  const o = JSON.parse(execFileSync("python3", ["-I", "kopru/ozet_ek.py", "hbarsiv=" + join(d, "hb")], { encoding: "utf8" }));
  assert.match(o.ek.urun.veri, /K1AAAAAA,2026-12-22,1,100,0/);
  assert.match(o.ek.urun.veri, /K2BBBBBB,2026-12-22,2,800,0/);
  assert.match(o.ek.urun.veri, /K1AAAAAA,2026-12-23,3,900,2/);
  const r = await ekDenetle(o.ek);
  assert.deepEqual(r.red, []); assert.ok(r.temiz.urun);
});
