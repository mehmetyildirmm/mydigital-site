"""GENEL MUDURLUK ODASI — PILOT v3
Prestijli, modern, kurumsal yonetici odasi.
- Makam masasi ve makam koltugu ELLE MODELLENDI (gercek ceviz kaplama + deri + metal)
- Misafir koltuklari AYRI oturma kosesinde
- Gercek duvar, tavan, cam bolme, KAPI ve PENCERE — siyah bosluk YOK
- Dogal gun isigi (pencere) + sicak LED (tavan ve vurgu)
"""
import bpy, math, os, sys, glob
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
C, D = bpy.context, bpy.data
KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOKU = os.path.join(KOK, "varliklar", "dokular")

def puruzsuzle(o):
    try: bpy.ops.object.shade_auto_smooth(angle=math.radians(35))
    except Exception: bpy.ops.object.shade_flat()

# ---------- MALZEMELER ----------
def duz(ad, renk, puruz=0.5, metal=0.0, gecirgen=0.0, ior=1.45, isik=0.0):
    m = D.materials.new(ad); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*renk, 1)
    b.inputs["Roughness"].default_value = puruz
    b.inputs["Metallic"].default_value = metal
    if gecirgen:
        b.inputs["Transmission Weight"].default_value = gecirgen
        b.inputs["IOR"].default_value = ior
    if isik:
        b.inputs["Emission Color"].default_value = (*renk, 1)
        b.inputs["Emission Strength"].default_value = isik
    return m

def dokulu(ad, klasor, olcek=1.0, puruzCarpan=1.0, metal=0.0, doygunluk=1.0, ton=None, parlaklik=1.0):
    """Poly Haven PBR doku setinden malzeme kurar (renk + normal + puruz + AO)."""
    kok = os.path.join(DOKU, klasor)
    m = D.materials.new(ad); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    koord = nt.nodes.new("ShaderNodeTexCoord")
    esle = nt.nodes.new("ShaderNodeMapping")
    esle.inputs["Scale"].default_value = (olcek, olcek, olcek)
    nt.links.new(koord.outputs["UV"], esle.inputs["Vector"])

    def gorsel(parca, renkUzayi="Non-Color"):
        yol = glob.glob(os.path.join(kok, parca + ".*"))
        if not yol: return None
        d = nt.nodes.new("ShaderNodeTexImage")
        d.image = D.images.load(yol[0]); d.image.colorspace_settings.name = renkUzayi
        nt.links.new(esle.outputs["Vector"], d.inputs["Vector"])
        return d

    renk = gorsel("renk", "sRGB")
    if renk:
        cikis = renk.outputs["Color"]
        # Poly Haven kaplama taramalari cok DOYGUNSUZDUR: american_walnut_veneer'in
        # ortalamasi (114,110,105), yani notr gri. Gercek cevize yaklasmak icin
        # doygunluk ve sicak ton duzeltmesi uygulanir.
        if doygunluk != 1.0:
            hs = nt.nodes.new("ShaderNodeHueSaturation")
            hs.inputs["Saturation"].default_value = doygunluk
            hs.inputs["Value"].default_value = parlaklik
            nt.links.new(cikis, hs.inputs["Color"]); cikis = hs.outputs["Color"]
        if ton:
            kar = nt.nodes.new("ShaderNodeMix"); kar.data_type = 'RGBA'
            kar.blend_type = 'MULTIPLY'; kar.inputs["Factor"].default_value = 1.0
            kar.inputs[6].default_value = (1, 1, 1, 1)
            kar.inputs[7].default_value = (*ton, 1)
            nt.links.new(cikis, kar.inputs[6]); cikis = kar.outputs[2]
        nt.links.new(cikis, b.inputs["Base Color"])
    pur = gorsel("puruz")
    if pur:
        if puruzCarpan != 1.0:
            mm = nt.nodes.new("ShaderNodeMath"); mm.operation = 'MULTIPLY'
            mm.inputs[1].default_value = puruzCarpan
            nt.links.new(pur.outputs["Color"], mm.inputs[0])
            nt.links.new(mm.outputs["Value"], b.inputs["Roughness"])
        else:
            nt.links.new(pur.outputs["Color"], b.inputs["Roughness"])
    nor = gorsel("normal")
    if nor:
        nh = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(nor.outputs["Color"], nh.inputs["Color"])
        nt.links.new(nh.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Metallic"].default_value = metal
    return m

CEVIZ   = dokulu("ceviz", "american_walnut_veneer", 1.6, 0.9, 0.0, 3.2, (0.78,0.44,0.21), 1.05)
CEVIZ_L = dokulu("ceviz_lamel","american_walnut_veneer",3.5, 0.9, 0.0, 3.0, (0.72,0.40,0.19), 1.0)
MESE_K  = dokulu("mese_koyu","black_oak_veneer",2.2, 1.0, 0.0, 2.4, (0.40,0.26,0.16), 0.75)
DERI    = dokulu("deri","brown_leather",3.0,0.85,0.0, 1.25, (0.80,0.62,0.52), 0.95)
HALI    = dokulu("hali","dirty_carpet",2.4, 1.0, 0.0, 1.1, (0.46,0.44,0.48), 0.85)
SIVA    = dokulu("siva","clay_plaster",2.0, 1.0, 0.0, 0.8, (0.92,0.89,0.84), 1.0)

ZEMIN   = duz("zemin_tas",   (0.345,0.318,0.288), 0.42)
KOYU    = duz("koyu_panel",  (0.115,0.128,0.158), 0.58)
TAVAN   = duz("tavan",       (0.86,0.85,0.83),   0.78)
CAM     = duz("cam",         (0.88,0.93,0.96),   0.02, 0.0, 1.0, 1.45)
KROM    = duz("krom",        (0.76,0.78,0.80),   0.16, 1.0)
METAL_K = duz("metal_koyu",  (0.14,0.15,0.18),   0.34, 1.0)
ALTIN   = duz("altin",       (0.78,0.60,0.27),   0.20, 1.0)
EKRAN   = duz("ekran",       (0.10,0.16,0.26),   0.08, 0.0, 0.0, 1.45, 2.4)
EKRAN2  = duz("ekran2",      (0.08,0.20,0.24),   0.08, 0.0, 0.0, 1.45, 2.0)
LED     = duz("led",         (1.0,0.93,0.82),    0.3,  0.0, 0.0, 1.45, 9.0)
LOGO_M  = duz("logo",        (1.0,0.96,0.90),    0.3,  0.0, 0.0, 1.45, 6.0)
GOK     = duz("gokyuzu",     (0.60,0.73,0.92),   0.5,  0.0, 0.0, 1.45, 1.25)

def kutu(ad, boyut, konum, malzeme, pah=0.010, seg=3, uv=True):
    # size=1 kup -0.5..+0.5 arasidir, yani kenari 1 birimdir.
    # scale dogrudan ISTENEN KENAR UZUNLUGUDUR; boyut/2 yazmak her seyi yariya dusurur.
    bpy.ops.mesh.primitive_cube_add(size=1, location=konum)
    o = C.object; o.name = ad; o.scale = (boyut[0], boyut[1], boyut[2])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if pah:
        b = o.modifiers.new("pah","BEVEL"); b.width=pah; b.segments=seg; b.limit_method='ANGLE'
    if uv:
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.cube_project(cube_size=1.0); bpy.ops.object.mode_set(mode='OBJECT')
    o.data.materials.append(malzeme); puruzsuzle(o)
    return o

def sil(ad, r, h, konum, malzeme, kenar=32, pah=0.005):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=konum, vertices=kenar)
    o = C.object; o.name = ad
    if pah:
        b = o.modifiers.new("pah","BEVEL"); b.width=pah; b.segments=2
    o.data.materials.append(malzeme); puruzsuzle(o)
    return o

_ph = {}
def getir(klasor, nesneler, ad, konum, olcek=1.0, donus=0.0):
    yol = glob.glob(os.path.join(KOK,"varliklar",klasor,"*.blend"))
    if not yol: print("EKSIK VARLIK:", klasor); return None
    bpy.ops.object.empty_add(location=konum); kok = C.object
    kok.name = ad; kok.scale=(olcek,)*3; kok.rotation_euler[2]=donus
    for n in nesneler:
        try:
            bpy.ops.wm.append(directory=yol[0]+"/Object/", filename=n, link=False, autoselect=True)
        except Exception as e:
            print("EKLENEMEDI", n, e); continue
        for o in C.selected_objects:
            if o.parent is None and o is not kok:
                o.parent = kok; o.matrix_parent_inverse.identity()
    return kok

# ================= ODA KABUGU 8.0 x 6.4 x 3.10 =================
G, D_, Y = 8.0, 6.4, 3.10
kutu("zemin",(G,D_,0.10),(0,0,-0.05),ZEMIN,0.004)
kutu("tavan",(G,D_,0.12),(0,0,Y+0.06),TAVAN,0.004)
# tavanda akustik koyu gobek (armaturler buraya gomulu)
kutu("tavan_gobek",(5.6,4.4,0.06),(0,0,Y-0.03),KOYU,0.006)

# ARKA DUVAR (+Y): koyu panel + dikey ceviz lamel + ALTUNBAS logosu
kutu("duvar_arka",(G,0.14,Y),(0,D_/2,Y/2),KOYU,0.006)
for i in range(30):
    x = -2.95 + i*0.205
    kutu(f"lamel_{i}",(0.090,0.052,Y-0.42),(x, D_/2-0.11, (Y-0.42)/2+0.21), CEVIZ_L, 0.005, 2)
kutu("lamel_ust_serit",(6.3,0.03,0.022),(-0.0,D_/2-0.145,Y-0.20),ALTIN,0.003)
kutu("lamel_alt_serit",(6.3,0.03,0.022),(-0.0,D_/2-0.145,0.21),ALTIN,0.003)

# KURUMSAL LOGO — sirketin kendi adi, lamel duvarda isikli
bpy.ops.object.text_add(location=(-2.55, D_/2-0.17, 2.18))
yazi = C.object; yazi.name="logo_altunbas"; yazi.data.body = "ALTUNBAŞ"
yazi.data.extrude = 0.012; yazi.data.size = 0.30; yazi.data.space_character = 1.12
yazi.rotation_euler = (math.pi/2, 0, 0)
yazi.data.materials.append(LOGO_M)
bpy.ops.object.text_add(location=(-2.52, D_/2-0.17, 1.92))
alt = C.object; alt.name="logo_alt"; alt.data.body = "AI OFFICE"
alt.data.extrude = 0.008; alt.data.size = 0.125; alt.data.space_character = 1.5
alt.rotation_euler = (math.pi/2, 0, 0); alt.data.materials.append(ALTIN)

# SOL DUVAR (-X): TAVANDAN ZEMINE PENCERE — dogal isik kaynagi
kutu("pencere_cerceve_alt",(0.16,D_,0.26),(-G/2,0,0.13),METAL_K,0.006)
kutu("pencere_cerceve_ust",(0.16,D_,0.22),(-G/2,0,Y-0.11),METAL_K,0.006)
kutu("pencere_cam",(0.025,D_-0.2,Y-0.40),(-G/2+0.01,0,(Y-0.40)/2+0.26),CAM,0.004)
for i in range(4):
    kutu(f"pencere_dikme_{i}",(0.085,0.085,Y-0.40),(-G/2+0.01,-2.4+i*1.6,(Y-0.40)/2+0.26),METAL_K,0.005)
# PENCERE DISI: parlak gokyuzu paneli — hem dogal isik hem SIYAH BOSLUK ENGELI
kutu("disari_gok",(0.05,D_+5,Y+4),(-G/2-1.5,0,1.4),GOK,0)
kutu("supurgelik_sol",(0.04,D_,0.10),(-G/2+0.17,0,0.05),MESE_K,0.004)

# SAG DUVAR (+X): cam bolme + GERCEK KAPI
kutu("sag_alt",(0.14,D_,0.28),(G/2,0,0.14),KOYU,0.006)
kutu("sag_ust",(0.14,D_,0.26),(G/2,0,Y-0.13),KOYU,0.006)
kutu("sag_cam",(0.028,D_-0.2,Y-0.54),(G/2,0,1.55),CAM,0.004)
for i in range(3):
    kutu(f"sag_dikme_{i}",(0.08,0.08,Y-0.54),(G/2,-2.1+i*1.45,1.55),METAL_K,0.006)
# KAPI: ceviz kanat + krom kol + cerceve
KY = 2.05
kutu("kapi_cerceve_sol",(0.16,0.09,2.30),(G/2,KY-0.52,1.15),METAL_K,0.006)
kutu("kapi_cerceve_sag",(0.16,0.09,2.30),(G/2,KY+0.52,1.15),METAL_K,0.006)
kutu("kapi_cerceve_ust",(0.16,1.13,0.10),(G/2,KY,2.35),METAL_K,0.006)
kutu("kapi_kanat",(0.052,0.96,2.26),(G/2-0.04,KY,1.13),CEVIZ,0.008)
kutu("kapi_cam",(0.020,0.30,1.35),(G/2-0.07,KY,1.42),CAM,0.004)
sil("kapi_kol",0.016,0.26,(G/2-0.11,KY-0.37,1.06),KROM,20)
C.object.rotation_euler[0]=math.pi/2
sil("kapi_kol_tab",0.022,0.05,(G/2-0.075,KY-0.37,1.06),KROM,20)
C.object.rotation_euler[1]=math.pi/2

# ON DUVAR (-Y): sivali duvar — kamera arkasinda ama SIYAH BOSLUK OLMASIN
kutu("duvar_on",(G,0.14,Y),(0,-D_/2,Y/2),SIVA,0.006)
kutu("supurgelik_on",(G,0.035,0.10),(0,-D_/2+0.09,0.05),MESE_K,0.004)

# ================= MAKAM MASASI (elle modellendi) =================
MX, MY = 0.35, 1.55
kutu("masa_tabla",(2.95,1.20,0.052),(MX,MY,0.748),CEVIZ,0.014,5)
kutu("masa_kenar",(2.99,1.24,0.016),(MX,MY,0.716),MESE_K,0.006)
kutu("masa_sirt",(2.62,0.055,0.62),(MX,MY-0.55,0.37),CEVIZ,0.008)
kutu("masa_kesme",(2.70,0.95,0.035),(MX,MY+0.05,0.095),METAL_K,0.006)
for s in (-1,1):
    kutu(f"masa_ayak_{s}",(0.075,0.92,0.68),(MX+s*1.33,MY+0.03,0.38),METAL_K,0.008)
# keson (sag yan)
kutu("keson",(0.52,0.78,0.60),(MX+0.92,MY+0.12,0.33),MESE_K,0.008)
for i in range(3):
    kutu(f"keson_cek_{i}",(0.012,0.70,0.165),(MX+0.655,MY+0.12,0.13+i*0.19),CEVIZ,0.004)
    sil(f"keson_kol_{i}",0.009,0.16,(MX+0.648,MY+0.12,0.13+i*0.19),KROM,16)
    C.object.rotation_euler[0]=math.pi/2
# yan kredenza (lamel duvarin onunde)
kutu("kredenza",(2.30,0.46,0.66),(MX-1.95,D_/2-0.42,0.33),MESE_K,0.010)
kutu("kredenza_tabla",(2.38,0.52,0.035),(MX-1.95,D_/2-0.42,0.678),CEVIZ,0.008)

# masa ustu: iki ekran, klavye, defter, kalemlik
kutu("ekran_ayak",(0.30,0.18,0.022),(MX+0.05,MY+0.40,0.782),METAL_K,0.006)
sil("ekran_boyun",0.028,0.26,(MX+0.05,MY+0.40,0.90),METAL_K,20)
kutu("ekran1_kasa",(0.68,0.030,0.40),(MX-0.30,MY+0.42,1.21),METAL_K,0.008)
kutu("ekran1",(0.655,0.012,0.375),(MX-0.30,MY+0.402,1.21),EKRAN,0.003)
kutu("ekran2_kasa",(0.68,0.030,0.40),(MX+0.40,MY+0.42,1.21),METAL_K,0.008)
kutu("ekran2",(0.655,0.012,0.375),(MX+0.40,MY+0.402,1.21),EKRAN2,0.003)
kutu("klavye",(0.44,0.145,0.016),(MX,MY-0.18,0.782),METAL_K,0.004)
kutu("fare",(0.065,0.105,0.028),(MX+0.33,MY-0.18,0.788),METAL_K,0.012,4)
kutu("defter",(0.22,0.30,0.024),(MX-0.95,MY-0.10,0.786),MESE_K,0.004)
sil("kalemlik",0.044,0.105,(MX-0.95,MY+0.26,0.826),KROM,24)

# ================= MAKAM KOLTUGU (elle modellendi, deri) =================
KX, KYY = MX+0.10, MY+1.12
kutu("k_oturak",(0.62,0.60,0.135),(KX,KYY,0.465),DERI,0.055,6)
kutu("k_sirt",(0.60,0.145,0.80),(KX,KYY+0.272,0.925),DERI,0.055,6)
kutu("k_sirt_dik",(0.12,0.10,0.74),(KX,KYY+0.345,0.90),METAL_K,0.025,4)
kutu("k_bas",(0.40,0.125,0.215),(KX,KYY+0.262,1.415),DERI,0.048,5)
for s in (-1,1):
    kutu(f"k_kol_{s}",(0.082,0.46,0.062),(KX+s*0.345,KYY-0.01,0.645),DERI,0.028,4)
    kutu(f"k_koldik_{s}",(0.042,0.042,0.155),(KX+s*0.345,KYY+0.115,0.545),KROM,0.008)
sil("k_direk",0.048,0.30,(KX,KYY,0.255),KROM,24)
sil("k_tabla",0.075,0.045,(KX,KYY,0.095),KROM,24)
for i in range(5):
    a = i*math.tau/5 + 0.35
    ay = kutu(f"k_ayak_{i}",(0.325,0.058,0.034),
              (KX+math.cos(a)*0.175, KYY+math.sin(a)*0.175, 0.062),KROM,0.010)
    ay.rotation_euler[2] = a
    sil(f"k_teker_{i}",0.033,0.025,(KX+math.cos(a)*0.325,KYY+math.sin(a)*0.325,0.033),METAL_K,16)
    C.object.rotation_euler[0]=math.pi/2

# ================= AYRI OTURMA KOSESI (pencere tarafi) =================
OX, OY = -2.35, -1.75
kutu("kose_hali",(3.30,2.80,0.016),(OX,OY,0.008),HALI,0.004)
getir("mid_century_lounge_chair",["mid_century_lounge_chair"],"misafir_1",
      (OX-0.95,OY+0.40,0),1.0, math.radians(-55))
getir("mid_century_lounge_chair",["mid_century_lounge_chair"],"misafir_2",
      (OX-0.95,OY-0.70,0),1.0, math.radians(-115))
getir("modern_arm_chair_01",["modern_arm_chair_01"],"misafir_3",
      (OX+0.95,OY-0.15,0),1.0, math.radians(95))
getir("modern_coffee_table_01",["modern_coffee_table_01"],"sehpa",(OX,OY-0.15,0),1.0)
getir("ceramic_vase_01",["ceramic_vase_01"],"sehpa_vazo",(OX,OY-0.15,0.405),0.8)

# ================= KITAPLIK, DOLAP, BITKILER =================
getir("Shelf_01",["Shelf_01"],"kitaplik",(-0.55,-D_/2+0.45,0),1.12,math.radians(180))
KITAP=[f"book_encyclopedia_set_01_book{i:02d}" for i in range(1,13)]
getir("book_encyclopedia_set_01",KITAP,"kitaplar",(-0.55,-D_/2+0.50,0.93),1.0,math.radians(180))
DOLAP=["drawer_cabinet"]+[f"drawer_cabinet_drawer_{i:02d}" for i in range(1,5)]
getir("drawer_cabinet",DOLAP,"dolap",(0.75,-D_/2+0.42,0),1.0,math.radians(180))
getir("potted_plant_01",["potted_plant_01_stem","potted_plant_01_pot",
      "potted_plant_01_pebbles","potted_plant_01_leaves"],"bitki_1",(-G/2+0.95,D_/2-0.95,0),1.0)
getir("potted_plant_01",["potted_plant_01_stem","potted_plant_01_pot",
      "potted_plant_01_pebbles","potted_plant_01_leaves"],"bitki_2",(G/2-0.95,-D_/2+0.95,0),0.85)
LAMBA=["geo_lamp-head","geo_lamp-head-button","geo_arm_1_a","geo_arm_1_b","geo_arm_1_c",
       "geo_arm_2_a","geo_arm_2_b","geo_base_pivot","geo_lamp-base-pivot","geo_middle-pivot",
       "geo_top-pivot","geo_pivot-holder"]
getir("desk_lamp_arm_01",LAMBA,"masa_lambasi",(MX-1.32,MY+0.30,0.774),1.0,math.radians(50))

# ================= AYDINLATMA =================
w = D.worlds.new("dunya"); C.scene.world = w; w.use_nodes = True
nt = w.node_tree; arka = nt.nodes["Background"]
hdri = os.path.join(KOK,"varliklar","hdri","studio_small_09_2k.hdr")
if os.path.exists(hdri):
    cev = nt.nodes.new("ShaderNodeTexEnvironment"); cev.image = D.images.load(hdri)
    nt.links.new(cev.outputs["Color"], arka.inputs["Color"])
    arka.inputs["Strength"].default_value = 2.6
else:
    arka.inputs[0].default_value=(0.10,0.12,0.16,1); arka.inputs[1].default_value=1.0
try: C.scene.world.cycles_visibility.camera = False
except Exception: pass

def alan(ad,konum,guc,bx,by,renk=(1.0,0.90,0.78),rot=(math.pi,0,0)):
    bpy.ops.object.light_add(type='AREA',location=konum)
    l=C.object; l.name=ad; l.data.energy=guc; l.data.color=renk
    l.data.shape='RECTANGLE'; l.data.size,l.data.size_y=bx,by; l.rotation_euler=rot
    try: l.visible_camera=False
    except Exception: pass
    return l

# DOGAL GUN ISIGI: pencereden iceri, genis ve yumusak
alan("gun_isigi",(-G/2+0.35,0.0,1.62),700,0.15,5.6,(0.86,0.92,1.0),(0,math.pi/2,0))
alan("gun_isigi_2",(-G/2+1.2,0.0,2.60),300,3.0,5.0,(0.88,0.93,1.0))
# SICAK LED: tavan armaturleri (gorunur govde + isik)
for i,yy in enumerate((-2.0,-0.65,0.70,2.05)):
    kutu(f"armatur_{i}",(5.1,0.11,0.055),(0,yy,Y-0.075),METAL_K,0.008)
    kutu(f"armatur_led_{i}",(4.95,0.075,0.012),(0,yy,Y-0.106),LED,0.002)
    alan(f"tavan_{i}",(0,yy,Y-0.14),150,4.8,0.11,(1.0,0.91,0.80))
alan("masa_vurgu",(MX,MY+0.1,2.55),190,2.4,1.3,(1.0,0.88,0.72))
alan("lamel_yalama",(0,D_/2-0.62,2.78),300,6.2,0.32,(1.0,0.85,0.66),(math.pi*0.84,0,0))
alan("arka_dolgu",(0,D_/2-1.3,2.20),150,5.0,0.9,(1.0,0.89,0.76),(math.pi*0.78,0,0))
alan("kose_vurgu",(OX,OY,2.60),150,2.6,2.2,(1.0,0.90,0.78))
alan("kapi_vurgu",(G/2-0.9,KY,2.60),110,1.2,1.4,(1.0,0.92,0.84))
alan("on_dolgu",(1.4,-D_/2+1.0,2.70),170,4.0,1.8,(1.0,0.93,0.86))

# ================= KAMERA =================
bpy.ops.object.camera_add(location=(3.48,-2.92,1.88))
kam=C.object; kam.data.lens=19; kam.data.sensor_width=36
yon = Vector((-1.05,0.85,0.98)) - kam.location
kam.rotation_euler = yon.to_track_quat('-Z','Y').to_euler()
C.scene.camera = kam

sc=C.scene
sc.render.engine='CYCLES'; sc.cycles.device='CPU'; sc.cycles.use_denoising=True
sc.cycles.max_bounces=10; sc.cycles.transmission_bounces=10
sc.view_settings.view_transform='Filmic'; sc.view_settings.look='Medium Contrast'
sc.view_settings.exposure=-0.15
sc.render.image_settings.file_format='PNG'

if __name__=="__main__":
    a=sys.argv
    ornek=int(a[a.index("--ornek")+1]) if "--ornek" in a else 48
    en=int(a[a.index("--en")+1]) if "--en" in a else 960
    cikti=a[a.index("--cikti")+1] if "--cikti" in a else "cikti/gm3.png"
    sc.cycles.samples=ornek; sc.render.resolution_x=en; sc.render.resolution_y=int(en*9/16)
    sc.render.filepath=os.path.abspath(cikti)
    os.makedirs(os.path.dirname(sc.render.filepath),exist_ok=True)
    import time; t=time.time()
    bpy.ops.render.render(write_still=True)
    mesh=[o for o in D.objects if o.type=='MESH']
    print(f"RENDER {en}px {ornek}ornek: {time.time()-t:.1f}sn {os.path.getsize(sc.render.filepath)}bayt")
    print(f"mesh:{len(mesh)} yuzey:{sum(len(o.data.polygons) for o in mesh)}")
