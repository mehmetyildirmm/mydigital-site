// Kullanım (altunbas-worker içinde): npm i --no-save three@0.187.0 esbuild && node ofis3d/paketle.mjs
// Sahneyi resmi three paketiyle tek dosyaya paketler. Çıktı: src/ofis3d-paket.js (elle düzenlenmez).
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";

const degistir = (metin, eski, yeni) => {
  if (!metin.includes(eski)) throw new Error("sahne kaynağı değişmiş: " + eski);
  return metin.replace(eski, yeni);
};
let s = readFileSync("ofis3d/sahne.kaynak.js", "utf8");
s = degistir(s, "  personelAnimasyon(t);", "  personelAnimasyon(0);"); // sahte hareket yok: sabit duruş
s = degistir(s, "bekliyor:     0x8696B5", "bekliyor:     0xD98A00");  // 2D plandaki sarı ile aynı
s = degistir(s, "three.js dosyaları CDN üzerinden alınıyor.", "Sahne hazırlanıyor.");
s += "\nwindow.ofis3dBirak = () => { motor.setAnimationLoop(null); gez.dispose(); motor.dispose(); motor.forceContextLoss(); };\n";

const lisans = readFileSync("node_modules/three/LICENSE", "utf8");
const c = await build({
  stdin: { contents: s, resolveDir: process.cwd(), sourcefile: "sahne.js" },
  bundle: true, minify: true, format: "esm", target: "es2020", write: false,
  legalComments: "inline", charset: "utf8",
  banner: { js: "/*! three.js r187\n" + lisans + "*/" },
});
writeFileSync("src/ofis3d-paket.js",
  "// ÜRETİLDİ: ofis3d/paketle.mjs — elle düzenlemeyin. three@0.187.0 (MIT).\n" +
  "export const SAHNE_JS = " + JSON.stringify(c.outputFiles[0].text) + ";\n" +
  "export const THREE_LISANS = " + JSON.stringify(lisans) + ";\n");
