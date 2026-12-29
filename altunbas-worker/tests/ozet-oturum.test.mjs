import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { oturumKarti } from "../src/bekobot-mobil.js";
import { ekDenetle } from "../src/kopru.js";

const betik = join(dirname(fileURLToPath(import.meta.url)), "..", "kopru", "ozet_ek.py");
const temel = { hepsiburada_durum: "erisildi", tarih: "2026-12-26T12:00:00+03:00",
  oturum_kontrolu: { tarayici: "Chrome oturumu" } };
function calistir(ek) {
  const yol = join(mkdtempSync(join(tmpdir(), "ot-")), "takip.txt");
  writeFileSync(yol, JSON.stringify({ id: "son-durum-hepsiburada", data: { ...temel, ...ek } }) + "\n");
  return JSON.parse(execFileSync("python3", ["-I", betik, "takip=" + yol], { encoding: "utf8", timeout: 20000 })).ek.oturum;
}
const deneme = (tarih, o) => ({ son_basarisiz_deneme: { tarih, ...o } });
const simdi = Date.parse("2026-12-26T12:45:00+03:00");

test("daha yeni basarisiz Chrome denemesi acik gosterilmez ve Worker semasindan gecer", async () => {
  const o = calistir(deneme("2026-12-26T12:40:00+03:00", { chrome: "OTURUM KAPALI - giris ekrani" }));
  assert.equal(o.durum, "oturum-kapali");
  assert.equal(o.olcum, "2026-12-26T12:40:00+03:00");
  assert.equal(oturumKarti({ oturum: o }, simdi).deger, "kapalı");
  assert.deepEqual((await ekDenetle({ oturum: o })).red, []);
});
test("baska nedenle basarisiz Chrome denemesi bilinmiyor olur", () => {
  const o = calistir(deneme("2026-12-26T12:40:00+03:00", { chrome: "zaman asimi" }));
  assert.equal(oturumKarti({ oturum: o }, simdi).deger, "bilinmiyor");
});
test("eski basarisiz deneme yeni basarili okumayi ezmez", () => {
  const o = calistir(deneme("2026-12-26T11:00:00+03:00", { chrome: "OTURUM KAPALI" }));
  assert.equal(o.durum, "erisildi");
  assert.equal(oturumKarti({ oturum: o }, simdi).deger, "açık");
});
test("saat dilimi farki dogru karsilastirilir", () => {
  const o = calistir(deneme("2026-12-26T09:40:00Z", { chrome: "OTURUM KAPALI" }));
  assert.equal(o.durum, "oturum-kapali");
});
test("yalniz uygulama ici tarayicinin basarisizligi Chrome durumunu degistirmez", () => {
  const o = calistir(deneme("2026-12-26T12:40:00+03:00", { dahili: "OTURUM KAPALI" }));
  assert.equal(o.durum, "erisildi");
});
test("aciklamali ve olumsuz kayitlar: kapali onekle, acik yalniz tam eslesmeyle", () => {
  const ic = (sonuc) => calistir({ uygulama_ici_tarayici_kontrolu: { sonuc, tarih: "2026-12-26T12:40:00+03:00" } }).icDurum;
  assert.equal(ic("OTURUM KAPALI - /v2/auth giris ekranina yonlendi"), "kapali");
  assert.equal(ic("Oturum kapalı (giriş ekranı)"), "kapali");
  assert.equal(ic("OTURUM ACIK"), "acik");
  for (const s of ["KAPALI DEGIL", "ACIK DEGIL", "erisilemedi - zaman asimi", "ACIK - dogrulanamadi"]) assert.equal(ic(s), null, s);
});
test("90 dakikayi asan uygulama ici olcum kapali gosterilmez", () => {
  const o = calistir({ tarih: "2026-12-26T12:40:00+03:00", uygulama_ici_tarayici_kontrolu: { sonuc: "OTURUM KAPALI - giris ekrani", tarih: "2026-12-26T11:00:00+03:00" } });
  const satir = oturumKarti({ oturum: o }, simdi).satirlar[1];
  assert.match(satir, /bilinmiyor/); assert.doesNotMatch(satir, /KAPALI/);
});
