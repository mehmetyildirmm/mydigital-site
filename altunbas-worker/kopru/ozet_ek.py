import sys,json,hashlib,re
from datetime import datetime
D={}
for arg in sys.argv[1:]:
  kol,yol=arg.split("=",1)
  for s in open(yol,encoding="utf-8"):
    i=s.find("{")
    if i<0: continue
    o=json.loads(s[i:])
    if "data" in o and isinstance(o["data"],dict): D.setdefault(kol,{})[str(o.get("id") or "guncel").split("/")[-1]]=o["data"]
def y(x): return int(x*100+0.5+1e-7)/100 if x>=0 else -int(-x*100+0.5+1e-7)/100
def m(x):
  t=("%.2f"%y(x)).rstrip("0").rstrip(".")
  return "0" if t in("","-0") else t
def yeni(a,b):
  try: return datetime.fromisoformat(str(a).replace("Z","+00:00"))>datetime.fromisoformat(str(b).replace("Z","+00:00"))
  except (ValueError,TypeError): return False
def oturum_sonucu(deger):
  def sade(x): return " ".join(x.upper().translate(str.maketrans("İIŞĞÜÖÇ", "IISGUOC")).replace("-"," ").replace("_"," ").split())
  ham=str(deger or "")
  if sade(ham) in ("ACIK", "OTURUM ACIK", "ERISILDI"): return "acik"
  # "OTURUM KAPALI - giris ekrani" gibi aciklamali kayit: yalniz ilk bolum okunur. "Acik" icin tam eslesme sart.
  if sade(re.split(r"\s[-–—]\s|[(:;,]", ham, maxsplit=1)[0]) in ("KAPALI", "OTURUM KAPALI"): return "kapali"
  return None
def paket(veri,**k): return dict(k,veri=veri,ozet=hashlib.sha256(veri.encode()).hexdigest()[:16])
cik={}
h=D.get("hbilan",{}).get("guncel")
if h and h.get("okunma"):
  S=[]
  for x in h["satirlar"]:
    if not (x.get("satista") and isinstance(x.get("fiyat"),(int,float)) and x["fiyat"]>0): continue
    o=x.get("oran"); r="%s:%s:%s"%(x["sku"],m(o) if isinstance(o,(int,float)) and o>0 else "",m(x["fiyat"]))
    k=x.get("kampanya") or {}
    if isinstance(k.get("fiyat"),(int,float)) and len(str(k.get("bit")))==10: r+=":%s:%s"%(m(k["fiyat"]),k["bit"])
    S.append(r)
  cik["hb"]=paket(";".join(S),okunma=h["okunma"],komisyonOkunma=h.get("komisyonOkunma"))
tk=D.get("takip",{}).get("son-durum-hepsiburada")
if tk and tk.get("hepsiburada_durum") and tk.get("tarih"):
  ok=tk.get("oturum_kontrolu") or {}; ic=tk.get("uygulama_ici_tarayici_kontrolu") or {}
  cik["oturum"]=dict(durum=str(tk["hepsiburada_durum"])[:40],olcum=tk["tarih"],
    tarayici="Chrome" if "chrome" in str(ok.get("tarayici","")).lower() else "uygulama içi" if ok.get("tarayici") else None,
    icDurum=oturum_sonucu(ic.get("sonuc")),
    icOlcum=ic.get("tarih"))
  # En yeni deneme kazanir: son basarili okumadan SONRAKI basarisiz Chrome denemesi "acik" gorunmemeli.
  # Yalniz uygulama ici tarayicinin basarisizligi Chrome durumunu degistirmez (icDurum ayrica gider).
  bd=tk.get("son_basarisiz_deneme") or {}
  if bd.get("chrome") and yeni(bd.get("tarih"),tk["tarih"]):
    cik["oturum"].update(durum="oturum-kapali" if oturum_sonucu(bd["chrome"]) == "kapali" else "bilinmiyor",
      olcum=bd["tarih"],tarayici="Chrome")
# satis: gun satirlari (masaustu satisHesapla/komSatirlari/hbHesapla ile ayni kurallar)
ars=D.get("siparisarsiv",{}); hb=D.get("hbarsiv",{}).get("guncel"); tyk=D.get("tykom",{}).get("guncel")
DIS={"Cancelled":0,"Returned":1,"UnSupplied":2}
son={}
for g in ars:
  for r in ars[g].get("satirlar") or []:
    o=str(ars[g].get("olcum") or "")
    if r["no"] not in son or o>son[r["no"]][0]: son[r["no"]]=(o,r.get("durum"))
oran={r["no"]:r for r in (tyk or {}).get("siparisler") or []}
num=lambda v: v if isinstance(v,(int,float)) else 0
T=[];gorulen=set();tyOlcum="";kapanissiz=[]
for g in sorted(ars):
  a=ars[g]
  if not a.get("satirlar") and a.get("satirlar")!=[]: continue
  s=[0]*4; dis=[[0,0],[0,0],[0,0]]; kom=0; ky=0; gk=set()
  for r in a["satirlar"]:
    if r.get("siparisGunu")!=g or r["no"] in gk: continue
    gk.add(r["no"]); du=son[r["no"]][1]
    if du in DIS: dis[DIS[du]][0]+=1; dis[DIS[du]][1]+=num(r.get("brut")); continue
    s[0]+=num(r.get("brut")); s[1]+=num(r.get("tutar")); s[2]+=1; s[3]+=num(r.get("adet"))
    if r["no"] not in gorulen:
      gorulen.add(r["no"]); k=oran.get(r["no"],{})
      if isinstance(k.get("oran"),(int,float)) and k["oran"]>0 and not (num(k.get("kalem"))>1) and isinstance(k.get("komisyon"),(int,float)): kom+=k["komisyon"]
      else: ky+=1
  tyOlcum=max(tyOlcum,str(a.get("olcum") or ""))
  T.append(",".join([g,m(s[0]),m(s[1]),str(s[2]),m(s[3]),str(dis[0][0]),m(dis[0][1]),str(dis[1][0]),m(dis[1][1]),str(dis[2][0]),m(dis[2][1]),m(kom),str(ky),"1" if a.get("tamam") is True else "0","1" if a.get("kapanis") else "0"]))
H=[];G={}
for r in (hb or {}).get("siparisler") or []:
  x=G.setdefault(r["gun"],[0,0,0,0,0,0,0,0])
  x[0]+=r["indirimli"]+r["indirim"]; x[1]+=r["indirimli"]; x[2]+=1; x[3]+=r["adet"]
  if r.get("talep"): x[4]+=1; x[5]+=r["indirimli"]
  if isinstance(r.get("komisyon"),(int,float)): x[6]+=r["komisyon"]
  else: x[7]+=1
for g in sorted(G):
  x=G[g]; H.append(",".join([g,m(x[0]),m(x[1]),str(x[2]),m(x[3]),str(x[4]),m(x[5]),m(x[6]),str(x[7])]))
if T or H:
  cik["satis"]=paket("T:"+";".join(T[-62:])+"|H:"+";".join(H[-62:]),tyOkunma=tyOlcum or None,hbOkunma=(hb or {}).get("okunma"),hbBas=(hb or {}).get("bas"),hbBit=(hb or {}).get("bit"))
# model bazli satis: kod,gun toplamlari. Kod = barkod; yoksa urun adindaki urun kodu.
import re
def kodu(r):
  k=str((oran.get(r["no"]) or {}).get("kod") or "")
  if not re.fullmatch(r"[0-9A-Za-z_.\-]{1,40}",k):
    b=re.findall(r"\b\d{8,13}\b",str(r.get("urun") or "")); k=b[-1] if b else "bilinmiyor"
  return k
UT={};UH={};gorulen=set()
for g in sorted(ars):
  for r in ars[g].get("satirlar") or []:
    if r.get("siparisGunu")!=g or r["no"] in gorulen: continue
    gorulen.add(r["no"])
    if son[r["no"]][1] in DIS: continue
    c=1 if num((oran.get(r["no"]) or {}).get("kalem"))>1 else 0
    x=UT.setdefault((g,kodu(r),c),[0,0]); x[0]+=num(r.get("adet")); x[1]+=num(r.get("brut"))
def kalemler(r):
  # masaustu uaHbKalemleri ile ayni kural; bayrak: 1 iade/talep, 2 kalem ayrintisi yok
  if r.get("kalemler"): return [(k.get("kod"),num(k.get("adet")),num(k.get("brut")),1 if k.get("talep") else 0) for k in r["kalemler"]]
  return [(r.get("kod"),num(r.get("adet")),r["indirimli"]+r["indirim"],(1 if r.get("talep") else 0)+(0 if r.get("adet")==1 else 2))]
for r in (hb or {}).get("siparisler") or []:
  for kod,adet,brut,b in kalemler(r):
    k=str(kod or "")
    if not re.fullmatch(r"[0-9A-Za-z_.\-]{1,40}",k): k="bilinmiyor"
    x=UH.setdefault((r["gun"],k,b),[0,0]); x[0]+=adet; x[1]+=brut
if UT or UH:
  gunler=sorted({k[0] for k in UT}|{k[0] for k in UH}); i=0
  while True:
    bas=gunler[i]
    bl=lambda D_: ";".join("%s,%s,%d,%s,%d"%(k,g,v[0],m(v[1]),c) for (g,k,c),v in sorted(D_.items()) if g>=bas)
    veri="T:"+bl(UT)+"|H:"+bl(UH)
    if len(veri)<=12000 or i==len(gunler)-1: break
    i+=1   # sigmazsa en eski gun cikar; kapsam "bas" ile bildirilir
  tg=sorted(x.split(",")[0] for x in T)
  cik["urun"]=paket(veri,bas=bas,tyBas=tg[0] if tg else None,tyBit=tg[-1] if tg else None,hbBas=(hb or {}).get("bas"),hbBit=(hb or {}).get("bit"),tyOkunma=tyOlcum or None,hbOkunma=(hb or {}).get("okunma"))
# yalniz degisen bloklar: onceki ozetler takip/son-durum-mobil-ek.ekOzet
onceki=(D.get("takip",{}).get("son-durum-mobil-ek") or {}).get("ekOzet") or {}
oz={k:hashlib.sha256(json.dumps(v,sort_keys=True,ensure_ascii=False).encode()).hexdigest()[:16] for k,v in cik.items()}
gonder={k:v for k,v in cik.items() if onceki.get(k)!=oz[k]}
print(json.dumps(dict(ek=gonder,ekOzet=oz),ensure_ascii=False,separators=(",",":")))
