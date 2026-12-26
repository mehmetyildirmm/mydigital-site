import test from "node:test";
import assert from "node:assert/strict";
import { hbDonem, gunDokumu, satisRaporu } from "../src/bekobot-mobil.js";

// Arsiv 26.12 09:22'de okundu; 26.12 icin siparis satiri yok.
const ek = (okunma = "2026-12-26T09:22:11+03:00", veri = "T:|H:2026-12-22,100,100,1,1,0,0,10,0") =>
  ({ satis: { veri, hbBas: "2026-12-20", hbBit: "2026-12-26", hbOkunma: okunma } });
const simdi = Date.parse("2026-12-26T14:45:00+03:00");
const metin = (r) => r.satirlar.join("\n");

test("gun kapanmadan okunan bos gun 0 TL gosterilmez", () => {
  assert.equal(hbDonem(ek(), "2026-12-26", "2026-12-26").olculemedi, true);
  const m = metin(satisRaporu(ek(), "2026-12-26", "2026-12-26", "Bugün", simdi));
  assert.match(m, /Hepsiburada: ölçülen sipariş yok/);
  assert.doesNotMatch(m, /Hepsiburada: 0/);
  assert.equal(gunDokumu(ek(), "2026-12-26", "2026-12-26", "2026-12-26")[0].hb, null);
});
test("kapanmis bos gun 0 kalir, siparisli gun degismez", () => {
  const g = gunDokumu(ek(), "2026-12-22", "2026-12-23", "2026-12-26");
  assert.match(g[0].hb, /^0/);
  assert.match(g[1].hb, /^100/);
  assert.equal(hbDonem(ek(), "2026-12-23", "2026-12-23").olculemedi, false);
});
test("gun siniri Istanbul saatine gore", () => {
  // 21:30Z = ertesi gun 00:30 Istanbul: 26.12 artik kapanmis sayilir
  const e = ek("2026-12-26T21:30:00Z");
  assert.match(gunDokumu(e, "2026-12-26", "2026-12-26", "2026-12-27")[0].hb, /^0/);
});
test("okuma zamani yoksa bos gun bilinmiyor", () => {
  assert.equal(gunDokumu(ek(""), "2026-12-23", "2026-12-23", "2026-12-26")[0].hb, null);
});
