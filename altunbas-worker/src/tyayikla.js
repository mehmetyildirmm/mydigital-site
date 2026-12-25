/* Trendyol MCP okumalarından müşteri kişisel verisini ayıklar (KVKK).
 * Kural: "Müşteri adı, telefon, adres YAZMA." Hepsiburada ayıklayıcısı kullanılır;
 * iade sebebi ve kargo firması adı (kişisel veri değil) korunur.
 * Yalnız MCP yanıtına uygulanır; Worker'ın iç hesapları ham yanıtla çalışır. */
import { hbKisiselAyikla } from "./hepsiburada.js";

const SEBEP = new Set(["customerClaimItemReason", "trendyolClaimItemReason"]);
const SEBEP_ALAN = ["id", "name", "code", "externalReasonId"];
const KORUNAN = new Set(["cargoProviderName"]);

function ayikla(deger, derinlik = 0) {
  if (derinlik > 12) return null;
  if (Array.isArray(deger)) return deger.map((x) => ayikla(x, derinlik + 1));
  if (!deger || typeof deger !== "object") return deger;
  const cikti = {};
  for (const [k, v] of Object.entries(deger)) {
    if (SEBEP.has(k)) {
      cikti[k] = Object.fromEntries(SEBEP_ALAN.filter((a) => v && v[a] !== undefined).map((a) => [a, v[a]]));
    } else if (KORUNAN.has(k) && typeof v === "string") {
      cikti[k] = v;
    } else if (/note/i.test(k)) {
      continue; /* serbest müşteri notu */
    } else {
      /* Alan adı kuralı tek anahtar üzerinde denenir, alt ağaç burada gezilir. */
      if (!(k in hbKisiselAyikla({ [k]: 0 }))) continue;
      cikti[k] = ayikla(v, derinlik + 1);
    }
  }
  return cikti;
}

export async function tyMcpYaniti(sozVerilen) {
  const c = await sozVerilen;
  if (!c || typeof c !== "object") return c;
  const { veri, ham, ...kalan } = c;
  /* ham: ayrıştırılamayan gövde kişisel veri taşıyabilir, verilmez. */
  return { ...kalan, veri: veri == null ? veri : ayikla(veri) };
}
