import json, os, sys, subprocess
HEDEF = "/home/claude/uretim/varliklar"
def al(url, nereye):
    os.makedirs(os.path.dirname(nereye), exist_ok=True)
    if os.path.exists(nereye) and os.path.getsize(nereye) > 0:
        return os.path.getsize(nereye), "mevcut"
    r = subprocess.run(["curl", "-sS", "--fail", "--max-time", "180", "-o", nereye, url],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"curl {r.returncode}: {r.stderr.strip()[:120]}")
    return os.path.getsize(nereye), "indi"

def jsonAl(url):
    r = subprocess.run(["curl", "-sS", "--fail", "--max-time", "60", url],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"curl {r.returncode}: {r.stderr.strip()[:120]}")
    return json.loads(r.stdout)

def varlik(kimlik, kalite="2k"):
    d = jsonAl(f"https://api.polyhaven.com/files/{kimlik}")
    b = d.get("blend", {})
    kal = kalite if kalite in b else list(b)[0]
    kayit = b[kal]["blend"]
    kok = os.path.join(HEDEF, kimlik)
    toplam = 0
    n, _ = al(kayit["url"], os.path.join(kok, os.path.basename(kayit["url"]))); toplam += n
    for yol, bilgi in (kayit.get("include") or {}).items():
        n, _ = al(bilgi["url"], os.path.join(kok, yol)); toplam += n
    return kal, toplam, 1 + len(kayit.get("include") or {})

def hdri(kimlik, kalite="2k"):
    d = jsonAl(f"https://api.polyhaven.com/files/{kimlik}")
    h = d["hdri"]; kal = kalite if kalite in h else list(h)[0]
    kayit = h[kal].get("hdr") or list(h[kal].values())[0]
    yol = os.path.join(HEDEF, "hdri", f"{kimlik}_{kal}.hdr")
    n, _ = al(kayit["url"], yol)
    return kal, n, yol

HARITA = {"Diffuse":"renk","nor_gl":"normal","Rough":"puruz","AO":"golge","Metal":"metal","Displacement":"yukseklik"}
def doku(kimlik, kalite="2k", bicim="jpg"):
    d = jsonAl(f"https://api.polyhaven.com/files/{kimlik}")
    kok = os.path.join(HEDEF, "dokular", kimlik); sonuc = {}
    for anahtar, ad in HARITA.items():
        if anahtar not in d: continue
        k = d[anahtar]
        kal = kalite if kalite in k else list(k)[0]
        b = bicim if bicim in k[kal] else list(k[kal])[0]
        url = k[kal][b]["url"]
        yol = os.path.join(kok, f"{ad}.{url.rsplit('.',1)[-1]}")
        try:
            al(url, yol); sonuc[ad] = yol
        except Exception as e:
            sonuc[ad] = f"HATA {e}"
    return sonuc


if __name__ == "__main__":
    for k in sys.argv[1:]:
        try:
            if k.startswith("doku:"):
                r = doku(k[5:]); print(f"DOKU  {k[5:]:28s} {list(r)}")
            elif k.startswith("hdri:"):
                kal, n, yol = hdri(k[5:]); print(f"HDRI {k[5:]:28s} {kal} {n/1e6:6.2f} MB")
            else:
                kal, n, adet = varlik(k)
                print(f"MODEL {k:28s} {kal} {n/1e6:6.2f} MB, {adet} dosya")
        except Exception as e:
            print(f"HATA  {k:28s} {type(e).__name__}: {e}")
