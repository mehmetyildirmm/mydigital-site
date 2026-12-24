/* Elle: node tests/sepette365-urunler-olcum.mjs — sentetik 737 uzun satır, okuma başına CPU. */
import { birlestir, sepette365Urunler } from "../src/sepette365.js";
const uzun = "Beko Sentetik Uzun Ürün Adı A Enerji Sınıfı Beyaz Kurutmalı ";
const kat = ["Çeyiz Setleri", "Buzdolabı", "Çamaşır Makinesi", "Ankastre Fırın", "Halı", "Televizyon", "Süpürge"];
const k = JSON.stringify({ degisti: 1, ...birlestir(Array.from({ length: 737 }, (_, i) => ["S" + i, "869" + String(i).padStart(10, "0"), "KOD-" + i + " XYZ",
  uzun + uzun.slice(0, 60) + i, "Beko", kat[i % 7], 1234500, "TRY", 1, i % 3, "https://example.invalid/urun/" + "a-".repeat(60) + i,
  "https://example.invalid/g/" + "b".repeat(90) + i + ".jpg"]), null) });
const env = { DURUM: { async get(a) { return JSON.parse(a.endsWith("katalog") ? k : "{}"); } } };
const ms = async (args, n = 60) => { const o = [];
  for (let i = 0; i < n; i++) { const a = process.cpuUsage(); JSON.stringify(await sepette365Urunler(env, args)); const b = process.cpuUsage(a); o.push((b.user + b.system) / 1000); }
  return { ilk: o[0].toFixed(1), ortanca: [...o].sort((x, y) => x - y)[n >> 1].toFixed(1) }; };
console.log("kayit KB", (k.length / 1024) | 0);
for (const a of [{}, { grup: "ceyizSetleri", stok: "stoklu" }, { ara: "kurutma" }, { sayfa: 10 }]) console.log(JSON.stringify(a), await ms(a));
