/* Mobil 3D ofis: aynı origin, harici kaynak yok, veri taşımaz.
   Personel verisi ana sayfadan postMessage ile gelir. Erişim denetimi uygulama.js'tedir. */
import { SAHNE_JS, THREE_LISANS } from "./ofis3d-paket.js";

const CERCEVE = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#4a453f;font:13px system-ui,sans-serif}
#sahnesarmal,#sahne{width:100%;height:100%;display:block;touch-action:none}
#durum{position:fixed;inset:auto 12px 12px;background:#fff;border-radius:10px;padding:10px}
#durum.gizli{display:none}
#odak{position:fixed;left:0;right:0;bottom:0;display:flex;gap:6px;overflow-x:auto;padding:8px;z-index:2;scrollbar-width:none}
#odak button{flex:none;min-height:36px;padding:0 12px;border:0;border-radius:18px;background:rgba(24,26,30,.82);color:#fff;font:13px system-ui,sans-serif}
#odak button[aria-pressed="true"]{background:#0a4dbe}
.etiket{position:fixed;display:none;transform:translate(-50%,-50%);padding:2px 6px;border-radius:5px;background:rgba(24,26,30,.85);color:#fff;font:600 11px system-ui,sans-serif;white-space:nowrap;pointer-events:none}
@media (pointer:coarse){.etiket{pointer-events:auto;padding:6px 8px}}
#durum{bottom:60px}
@media (orientation:portrait) and (max-width:760px) and (min-height:640px){
#sahnesarmal{height:calc(100% - 218px)}
#odak{display:grid;grid-template-columns:repeat(4,1fr);grid-auto-rows:44px;height:218px;box-sizing:border-box;overflow:hidden}
#odak button{min-width:0;padding:0 2px;line-height:1.15}
#durum{bottom:226px}}</style></head><body>
<div id="sahnesarmal"><canvas id="sahne"></canvas></div><div id="odak"></div><div id="durum">3D sahne yükleniyor…</div>
<script>
(function(){
  const ust = (m) => parent.postMessage(Object.assign({kaynak:"ofis3d"}, m), location.origin);
  const ESLEME = { iyi:"tamamlandi", bekle:"bekliyor", kotu:"hata" };
  let kisiler = {};
  window.KADRO = []; window.PERSONEL_DURUM = {};
  window.ajanDogrulamasi = (id) => ({ dogrulandi: !!ESLEME[kisiler[id]] });
  window.panelAc = (kod) => ust({ tip:"kisi", kod });
  window.addEventListener("message", (e) => {
    if (e.origin !== location.origin || e.source !== parent || !e.data || e.data.tip !== "kadro") return;
    kisiler = Object.fromEntries(e.data.kisiler.map((k) => [k.kod, k.durum]));
    window.KADRO = Object.keys(kisiler).map((id) => ({ id }));
    window.PERSONEL_DURUM = Object.fromEntries(window.KADRO.map((k) => [k.id, ESLEME[kisiler[k.id]]]));
    window.ofis3dYeni.durumTazele();
  });
  const hata = () => ust({ tip:"hata" });
  window.addEventListener("error", hata, true);
  window.addEventListener("unhandledrejection", hata);
  window.addEventListener("ofis3d-hazir", () => ust({ tip:"hazir" }));
  document.getElementById("sahne").addEventListener("webglcontextlost", () => ust({ tip:"kayip" }));
})();
</script><script type="module" src="/uygulama/3d/sahne.js"></script></body></html>`;

export function ofis3dYaniti(dosya, basliklar) {
  const h = (tip) => ({ ...basliklar, "cache-control": "private, no-store", "content-type": tip + "; charset=utf-8" });
  if (dosya === "cerceve") return new Response(CERCEVE, { headers: h("text/html") });
  if (dosya === "sahne.js") return new Response(SAHNE_JS, { headers: h("application/javascript") });
  if (dosya === "LICENSE") return new Response(THREE_LISANS, { headers: h("text/plain") });
  return new Response("Bulunamadı", { status: 404, headers: h("text/plain") });
}
