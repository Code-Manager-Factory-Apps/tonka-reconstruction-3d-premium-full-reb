#!/usr/bin/env python3
"""Create the game's original bundled artwork without network access.

Requires Pillow (`python -m pip install Pillow`). All output is deterministic and
contains no third-party imagery, logos, or marks. Optional SDXL work belongs in
colab_sdxl_turbo.ipynb; this script remains the offline production fallback.
"""
from pathlib import Path
import math, random
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parents[1] / 'public' / 'assets'
OUT.mkdir(parents=True, exist_ok=True)
random.seed(42017)

PALETTES = {
 'title': ((19,43,59),(250,165,83),(102,147,126),(42,71,76),(237,178,65)),
 'loading': ((22,49,70),(207,224,222),(79,122,113),(55,78,79),(243,176,68)),
 'garage': ((31,54,67),(223,160,91),(111,137,123),(54,72,76),(241,174,64)),
 'quarry': ((39,53,62),(238,165,83),(122,124,111),(66,75,73),(240,177,64)),
 'road': ((33,62,70),(249,183,103),(111,151,129),(55,79,78),(243,181,70)),
 'skyscraper': ((33,56,74),(244,165,98),(119,151,151),(61,76,83),(242,178,65)),
 'snowplow': ((39,65,84),(244,174,102),(169,200,201),(73,100,107),(242,177,66)),
 'goldmine': ((32,48,57),(235,156,78),(109,125,105),(57,70,68),(245,189,72)),
}

def gradient(size, top, bottom):
    w,h=size; im=Image.new('RGB',size); p=im.load()
    for y in range(h):
        t=y/max(1,h-1); c=tuple(round(top[i]*(1-t)+bottom[i]*t) for i in range(3))
        for x in range(w): p[x,y]=c
    return im

def poly(draw, pts, fill, outline=None, width=1): draw.polygon(pts, fill=fill, outline=outline, width=width)

def cloud(draw,x,y,s,c):
    for dx,dy,r in [(0,9,13),(15,2,18),(34,9,14),(18,13,16)]: draw.ellipse((x+(dx-r)*s,y+(dy-r)*s,x+(dx+r)*s,y+(dy+r)*s),fill=c)

def vehicle(draw, x, y, s, yellow, dark, accent, style=0):
    # Chunky original utility vehicle silhouette with dimensional planes.
    draw.ellipse((x-8*s,y+43*s,x+153*s,y+66*s),fill=(28,39,42))
    poly(draw,[(x,y+13*s),(x+34*s,y+13*s),(x+48*s,y),(x+100*s,y),(x+113*s,y+13*s),(x+143*s,y+17*s),(x+150*s,y+43*s),(x-3*s,y+43*s)],yellow)
    poly(draw,[(x+48*s,y+4*s),(x+94*s,y+4*s),(x+105*s,y+17*s),(x+42*s,y+17*s)],(172,199,195))
    poly(draw,[(x+50*s,y+7*s),(x+69*s,y+7*s),(x+69*s,y+15*s),(x+45*s,y+15*s)],(217,231,222))
    poly(draw,[(x+74*s,y+7*s),(x+91*s,y+7*s),(x+99*s,y+15*s),(x+74*s,y+15*s)],(195,218,216))
    draw.rectangle((x+4*s,y+23*s,x+36*s,y+31*s),fill=accent)
    draw.rectangle((x+119*s,y+25*s,x+142*s,y+35*s),fill=dark)
    draw.line((x+14*s,y+35*s,x+135*s,y+35*s),fill=(255,209,111),width=max(1,int(s*2)))
    for wx in (29,118):
        draw.ellipse((x+wx*s,y+32*s,x+(wx+30)*s,y+62*s),fill=(25,35,39))
        draw.ellipse((x+(wx+6)*s,y+38*s,x+(wx+24)*s,y+56*s),fill=(134,146,139))
        draw.ellipse((x+(wx+11)*s,y+43*s,x+(wx+19)*s,y+51*s),fill=(202,190,154))
    draw.rectangle((x+141*s,y+24*s,x+149*s,y+29*s),fill=(255,224,146))

def illustration(name, size, mode=0):
    sky, sun, far, ground, yellow=PALETTES[name]
    w,h=size; im=gradient(size,tuple(min(255,c+28) for c in sky),sky); d=ImageDraw.Draw(im)
    # sunlit haze and layered hills
    d.ellipse((w*.68,-h*.20,w*1.03,h*.34),fill=tuple(min(255,c+55) for c in sky))
    d.ellipse((w*.76,h*.10,w*.89,h*.34),fill=sun)
    for i in range(4):
        base=int(h*(.50+i*.085)); col=tuple(max(0,min(255,c-i*7)) for c in far)
        pts=[(0,base)] + [(int(w*j/8),base-random.randint(12,65)) for j in range(9)] + [(w,h),(0,h)]
        poly(d,pts,col)
    # site-specific structure
    if name in ('title','loading','garage'):
        d.rectangle((w*.08,h*.38,w*.42,h*.68),fill=(42,56,60)); d.polygon([(w*.04,h*.40),(w*.24,h*.28),(w*.46,h*.40)],fill=(53,66,65))
        for xx in (.13,.25,.35): d.rectangle((w*xx,h*.46,w*(xx+.055),h*.58),fill=(250,191,111))
        d.rectangle((w*.08,h*.62,w*.42,h*.66),fill=(28,43,46))
    elif name=='quarry':
        for i in range(8):
            x=random.randrange(w); y=random.randrange(int(h*.44),int(h*.68)); r=random.randrange(18,55)
            poly(d,[(x-r,y+r*.5),(x-r*.5,y-r*.5),(x+r*.4,y-r),(x+r,y+r*.2),(x+r*.6,y+r*.7)],(92+i*3,98+i*2,90+i*2))
    elif name=='road':
        poly(d,[(w*.4,h),(w*.58,h),(w*.56,h*.63),(w*.51,h*.58)],(72,81,79))
        for yy in (.70,.82,.94): d.line((w*.49,yy*h,w*.51,yy*h),fill=(225,204,154),width=max(2,w//130))
    elif name=='skyscraper':
        for i in range(4):
            x=w*(.60+i*.065); ht=h*(.28+i*.045)
            d.rectangle((x,h*.62-ht,x+w*.055,h*.62),fill=(73+i*5,91+i*5,98+i*4))
            for yy in range(int(h*.62-ht+12),int(h*.60),22): d.rectangle((x+8,yy,x+17,yy+7),fill=(248,190,119))
        d.line((w*.52,h*.25,w*.86,h*.25),fill=(50,54,55),width=8); d.line((w*.59,h*.25,w*.59,h*.55),fill=(50,54,55),width=6)
    elif name=='snowplow':
        d.polygon([(0,h*.53),(w*.17,h*.30),(w*.34,h*.51),(w*.48,h*.27),(w*.65,h*.53),(w*.81,h*.33),(w,h*.56),(w,h),(0,h)],fill=(184,208,206))
    elif name=='goldmine':
        d.ellipse((w*.62,h*.35,w*.97,h*.71),fill=(77,66,52)); d.ellipse((w*.68,h*.42,w*.93,h*.67),fill=(46,51,48))
        for i in range(24):
            x=random.randint(int(w*.68),int(w*.93)); y=random.randint(int(h*.43),int(h*.65)); r=random.randint(2,5)
            d.ellipse((x-r,y-r,x+r,y+r),fill=(248,194+random.randint(0,45),88))
    # foreground terrain strata
    d.polygon([(0,h*.70),(w*.2,h*.65),(w*.43,h*.73),(w*.69,h*.66),(w,h*.72),(w,h),(0,h)],fill=ground)
    d.polygon([(0,h*.82),(w*.35,h*.75),(w*.72,h*.80),(w,h*.74),(w,h),(0,h)],fill=tuple(max(0,c-12) for c in ground))
    # grass and rock details
    for _ in range(w//9):
        x=random.randrange(w); y=random.randrange(int(h*.72),h); col=random.choice([(133,146,111),(157,154,112),(84,111,93)])
        d.line((x,y,x+random.randint(-4,4),y- random.randint(3,10)),fill=col,width=2)
    vehicle(d,int(w*.23),int(h*.59),w/900,yellow,(38,46,46),(211,124,58),mode)
    # warm vignette drawn as translucent edge strips
    ov=Image.new('RGBA',size,(0,0,0,0)); od=ImageDraw.Draw(ov)
    for i in range(26):
        a=int(14*(1-i/26)); od.rectangle((i,i,w-1-i,h-1-i),outline=(12,24,31,a))
    return Image.alpha_composite(im.convert('RGBA'),ov).convert('RGB')

def save_art(name, size, mode=0):
    im=illustration(name,size,mode); im.save(OUT/f'{name if name not in ("title","loading") else name+"-diorama" if name=="title" else "loading-splash"}.webp','WEBP',quality=87,method=6)

def draw_certificate():
    w,h=1600,1130
    im=Image.new('RGBA',(w,h),(250,246,231,0)); d=ImageDraw.Draw(im)
    d.rounded_rectangle((24,24,w-24,h-24),radius=36,outline=(119,81,38,255),width=11)
    d.rounded_rectangle((48,48,w-48,h-48),radius=28,outline=(202,160,83,255),width=4)
    # corner leaves, stars, and fine geometric ticks
    for x,sgn in ((83,1),(w-83,-1)):
      for y,ys in ((83,1),(h-83,-1)):
        for j in range(5):
          xx=x+sgn*j*18; yy=y+ys*j*18
          d.ellipse((xx-5,yy-5,xx+5,yy+5),fill=(181,133,56,235))
    im.save(OUT/'cert-border.png',optimize=True)
    seal=Image.new('RGBA',(512,512),(0,0,0,0)); sd=ImageDraw.Draw(seal)
    sd.ellipse((22,22,490,490),fill=(148,94,34,255),outline=(255,221,144,255),width=13)
    sd.ellipse((47,47,465,465),fill=(226,177,75,255),outline=(255,238,183,255),width=8)
    sd.ellipse((79,79,433,433),fill=(197,139,47,255),outline=(245,214,139,255),width=5)
    for a in range(0,360,30):
      x=256+142*math.cos(math.radians(a)); y=256+142*math.sin(math.radians(a)); sd.regular_polygon((x,y,13),5,rotation=a,fill=(255,232,164,255))
    sd.regular_polygon((256,246,103),5,rotation=-90,fill=(255,225,129,255),outline=(255,245,199,255))
    # central abstract road and sun mark
    sd.line((219,292,247,226,265,261,294,204),fill=(121,76,35,255),width=15)
    sd.ellipse((237,157,273,193),fill=(255,241,185,255))
    seal.save(OUT/'cert-gold-seal.png',optimize=True)
    frame=Image.new('RGBA',(1600,1130),(0,0,0,0)); fd=ImageDraw.Draw(frame)
    fd.rounded_rectangle((12,12,1588,1118),radius=50,outline=(240,191,92,255),width=16)
    fd.rounded_rectangle((37,37,1563,1093),radius=36,outline=(255,236,184,255),width=5)
    for x in (74,1526):
      for y in (74,1056): fd.regular_polygon((x,y,19),8,fill=(246,201,109,255))
    frame.save(OUT/'cert-master-frame.png',optimize=True)

def texture(kind, base, spread, detail):
    n=256; im=Image.new('RGB',(n,n)); p=im.load()
    # Periodic multi-octave trigonometric and lattice noise makes edges tile continuously.
    lattice=[[random.uniform(-1,1) for _ in range(16)] for _ in range(16)]
    def value_noise(x,y):
      gx=x*16/n; gy=y*16/n; ix=int(gx); iy=int(gy); fx=gx-ix; fy=gy-iy
      # Smooth interpolation with wrapped lattice lookup.
      fx=fx*fx*(3-2*fx); fy=fy*fy*(3-2*fy)
      a=lattice[iy%16][ix%16]*(1-fx)+lattice[iy%16][(ix+1)%16]*fx
      b=lattice[(iy+1)%16][ix%16]*(1-fx)+lattice[(iy+1)%16][(ix+1)%16]*fx
      return a*(1-fy)+b*fy
    for y in range(n):
      for x in range(n):
        v=(math.sin(2*math.pi*x/n*3+math.sin(2*math.pi*y/n*2))*0.22 + math.cos(2*math.pi*y/n*5+math.cos(2*math.pi*x/n*4))*0.16 + math.sin(2*math.pi*(x+y)/n*7)*0.12 + value_noise(x,y)*.28)
        p[x,y]=tuple(max(0,min(255,int(c+spread*v))) for c in base)
    d=ImageDraw.Draw(im,'RGBA')
    for _ in range(detail):
      x=random.randrange(n); y=random.randrange(n); r=random.choice([1,1,2,3]); a=random.randrange(15,48)
      c=random.choice([(255,255,255,a),(0,0,0,a)])
      for ox in (-n,0,n):
        for oy in (-n,0,n):
          if -r <= x+ox <= n+r and -r <= y+oy <= n+r:
            d.ellipse((x+ox-r,y+oy-r,x+ox+r,y+oy+r),fill=c)
    im.save(OUT/f'tex-{kind}.webp','WEBP',quality=84,method=6)

def app_icon():
    im=Image.new('RGBA',(512,512),(19,43,59,255)); d=ImageDraw.Draw(im)
    d.rounded_rectangle((20,20,492,492),radius=110,fill=(29,61,72),outline=(247,190,91),width=10)
    d.ellipse((65,74,445,454),fill=(238,163,78))
    d.polygon([(55,320),(142,206),(212,296),(298,161),(458,327),(458,436),(55,436)],fill=(89,128,112))
    vehicle(d,115,268,1.8,(250,187,69),(36,48,50),(202,110,52))
    im.save(OUT/'app-icon-source.png',optimize=True)

def icons_svg():
    symbols=[('play','M5 3l14 9-14 9z'),('back','M19 12H5m7 7-7-7 7-7'),('sound','M4 10v4h4l5 4V6l-5 4H4m12-1a5 5 0 010 6m2-9a9 9 0 010 12'),('star','m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z'),('gear','M12 8a4 4 0 100 8 4 4 0 000-8z')]
    s=['<svg xmlns="http://www.w3.org/2000/svg" style="display:none">']
    for name,path in symbols: s.append(f'<symbol id="icon-{name}" viewBox="0 0 24 24"><path d="{path}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></symbol>')
    s.append('</svg>'); (OUT/'icons-sheet.svg').write_text('\n'.join(s),encoding='utf-8')

# Wide hero illustrations and six individually art-directed site cards.
for key in ('title','loading'):
    save_art(key,(1280,720))
for i,key in enumerate(('garage','quarry','road','skyscraper','snowplow','goldmine')):
    im=illustration(key,(800,520),i)
    im.save(OUT/f'card-{key}.webp','WEBP',quality=87,method=6)
for kind,base,spread,detail in [
 ('gravel',(124,119,103),34,950),('dirt',(126,82,52),39,800),('snow',(208,220,220),28,650),
 ('asphalt',(68,76,77),30,400),('grass',(91,119,77),42,850),('concrete',(151,153,145),23,450)]: texture(kind,base,spread,detail)
draw_certificate(); app_icon(); icons_svg()
print(f'Generated original offline art in {OUT}')
