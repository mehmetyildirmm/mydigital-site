import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { uygulamaIstegi } from "../src/uygulama.js";

const html = await (await uygulamaIstegi(new Request("https://ornek.test/uygulama/"), {}, async () => ({}))).text();
const betik = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");

function ozet(gun, simdi) {
  const oge = () => ({ innerHTML: "", textContent: "", addEventListener() {}, setAttribute() {}, dataset: {} });
  class Saat extends Date { static now() { return Date.parse(simdi); } }
  const ortam = { Date: Saat, document: { querySelector: oge, querySelectorAll: () => [], addEventListener() {} },
    fetch: () => new Promise(() => {}), navigator: {}, window: { addEventListener() {} }, setTimeout, clearTimeout };
  vm.createContext(ortam);
  vm.runInContext(betik + "\nglobalThis.__o = (g) => { VERI = { bugun: { gun: g, brutCiro: 1 } }; return ekranOzet(); };", ortam);
  return ortam.__o(gun);
}

test("gece yarısından sonra dünün özeti Bugün diye gösterilmez", () => {
  const h = ozet("2026-12-25", "2026-12-26T00:05:00+03:00");
  assert.match(h, /Son kayıt · 2026-12-25 \(bugünün verisi değil\)/);
  assert.doesNotMatch(h, /<h2>Bugün · /);
});
test("aynı İstanbul gününde Bugün başlığı kalır", () => {
  assert.match(ozet("2026-12-26", "2026-12-25T21:30:00Z"), /<h2>Bugün · 2026-12-26</);
});
test("gün bilgisi yoksa okunmadı yazar", () => {
  assert.match(ozet(undefined, "2026-12-26T10:00:00+03:00"), /Bugünün verisi okunmadı/);
});
