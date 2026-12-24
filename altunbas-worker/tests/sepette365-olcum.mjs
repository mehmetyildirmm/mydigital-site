/* Elle çalıştırılır: node tests/sepette365-olcum.mjs — sentetik ~6,8 MB ile adım başına CPU. */
import { sepette365Adimi, bloklariAyristir, zarfDenetle } from "../src/sepette365.js";
import { urun, xml } from "./sepette365-ornek.mjs";
const govde = xml(Array.from({ length: 737 }, (_, i) => urun(i, { aciklama: "<p>deneme metni</p>".repeat(440) })));
const bayt = new TextEncoder().encode(govde);
const cpu = async (f) => { const a = process.cpuUsage(); const r = await f(); const b = process.cpuUsage(a); return [(b.user + b.system) / 1000, r]; };
console.log("bayt", bayt.length, "tek seferde CPU ms", (await cpu(() => { zarfDenetle(bayt); bloklariAyristir(new TextDecoder().decode(bayt)); }))[0].toFixed(1));
const m = new Map();
const env = { SEPETTE365_XML_URL: "https://example.invalid/x", DURUM: {
  async get(k, t) { const v = m.get(k); return v ? (t === "json" ? JSON.parse(v.v) : v.v) : null; },
  async getWithMetadata(k) { const v = m.get(k); return { value: v.v.buffer, metadata: v.meta }; },
  async put(k, v, o) { m.set(k, { v, meta: o?.metadata }); } } };
const sureler = {};
for (let i = 0; i < 100; i++) {
  const hazir = i ? null : new Response(bayt); /* ağ kopyası ölçüme girmez */
  const [ms, r] = await cpu(() => sepette365Adimi(env, { getir: async () => hazir, simdi: 1e12 + i * 60000 }));
  (sureler[r.adim] ||= []).push(ms);
  if (r.adim === "bitti" || r.adim === "hata") break;
}
for (const [k, v] of Object.entries(sureler)) console.log(k, "adet", v.length, "ort", (v.reduce((a, b) => a + b) / v.length).toFixed(1), "azami", Math.max(...v).toFixed(1));
