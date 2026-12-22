"""离线剪纸插画生成器。只发布缺失的预设，已有目录一律保留。"""
import math
import random
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageColor, ImageDraw, ImageFilter

if __package__:
    from .books import ASSETS, LAYERS, STAGES, save_book
else:
    from books import ASSETS, LAYERS, STAGES, save_book

STORIES = {
    "breath": ("山谷慢慢呼吸", "焦虑舒缓", [
        "小兔跑了好远，心口还咚咚地响。山那边，好像总有事在催它。",
        "它在草坡上坐下。今天的路，走到这里也可以。",
        "风吹过长草，草叶伏下，又抬起。小兔跟着它们，慢慢呼出一口气。",
        "远山还在老地方。小兔挑了一条开着小花的路，按自己的步子走。"]),
    "harbor": ("灯塔留了一盏灯", "孤独陪伴", [
        "小船漂在蓝得很深的海上。它说了声晚安，只有浪花应了一声。",
        "小船收了帆，让海水轻轻摇着它。原来它有些想家了。",
        "远处的灯塔眨了一下眼睛。小船也把自己的小灯点亮了。",
        "天亮时，海鸥沿着桅杆飞了一圈。昨晚那两盏灯，已经照见了彼此。"]),
    "sunshower": ("雨停在蘑菇伞上", "雨后放晴", [
        "下了一整天的雨，小鸭盼着去看的花都低下了头。",
        "它躲进一把蘑菇伞下，听着雨点敲鼓。难过的时候，它也想在这里待一会儿。",
        "滴答，滴答。鼓声渐渐稀了，水洼里露出一角蓝天。",
        "小鸭踩着亮晶晶的水花出发了。第一朵抬起头的花，就开在脚边。"])
}
SKIES = [
    ["#47567C","#7586A8","#E5AD95","#8CCEC4"],
    ["#20284F","#343763","#685C92","#EEA780"],
    ["#475D71","#688995","#93B4B3","#72C1CF"]]
BASES = ["#254A49","#183651","#1D5453"]
ACCENTS = ["#FFC178","#FF9A65","#F9C54D"]
W, H = 1200, 800


def mix(a, b, t):
    return tuple(round(i*(1-t)+j*t) for i,j in zip(ImageColor.getrgb(a), ImageColor.getrgb(b)))


def draw_page(directory, theme, n):
    rng = random.Random(100*theme+n)
    sky, base, gold = SKIES[theme][n-1], BASES[theme], ACCENTS[theme]
    paper = "#FFF3D6"
    bg = Image.new("RGB", (W,H))
    mg, fg = [Image.new("RGBA", (W,H)) for _ in range(2)]
    d = ImageDraw.Draw(bg)

    def oval(x,y,rx,ry,c):
        d.ellipse((x-rx,y-ry,x+rx,y+ry),fill=c)

    def hill(level, amplitude, phase, color):
        points = [(x, level+amplitude*(math.sin(x/166+phase)+.28*math.cos(x/68+phase))) for x in range(0,W+1,3)]
        d.polygon(points+[(W,H),(0,H)],fill=color)

    for y in range(H):
        d.line((0,y,W,y),mix(sky, "#FFE0B7" if n>2 else "#BAC5D0",min(1,y/560)))
    sx,sy = 905-94*n, 307-35*n
    if theme!=2 or n>=3:
        for radius in (148,117,85):
            oval(sx,sy,radius,radius,mix(sky,paper,{148:.27,117:.48,85:1}[radius]))
        if theme==1 and n<3:
            oval(sx+29,sy-23,77,77,mix(sky,"#BAC5D0",.35))
    for _ in range(55):
        x,y = rng.randrange(W),rng.randrange(300)
        r = rng.choice([1,2,3])
        oval(x,y,r,r,paper)
    for i in range(6):
        x,y = rng.randrange(-40,1220),rng.randrange(70,345)
        for offset in range(-90,91,30):
            oval(x+offset,y,65,rng.randint(9,25),mix(sky,paper,.35+i*.055))
    for i in range(3):
        hill(400+45*i,70-i*8,n+i*2,mix(sky,base,.24+i*.23))
    if theme==2 and n==4:
        for i,c in enumerate(["#F59A79","#FFCE82","#F8E9AD","#B1E0AB","#9FCEED"]):
            d.arc((70+i*13,85+i*13,1010-i*13,1025-i*13),195,338,c,14)
    if theme==1:
        for y in range(476,H):
            d.line((0,y,W,y),mix(sky,base,min(1,(y-476)/270+.16)))
        for _ in range(240):
            y = rng.randrange(480,710)
            x = rng.randrange(W)
            d.line((x,y,x+rng.randrange(8,82),y),paper if abs(x-sx)<rng.randrange(22,100) else mix(sky,paper,.32),2)

    d = ImageDraw.Draw(mg)
    if theme==1:
        x = 1040-72*n
        oval(x,490,205,51,base)
        d.polygon([(x-43,479),(x-22,285),(x+22,285),(x+43,479)],paper)
        for y in (330,400):
            d.polygon([(x-26,y),(x+26,y),(x+30,y+28),(x-30,y+28)],"#D8634E")
        if n>=3:
            d.polygon([(x,260),(x-510,346),(x-500,465)],"#FFE2A3")
        d.rectangle((x-28,239,x+28,287),gold if n>=3 else base)
        d.polygon([(x-45,239),(x,199),(x+45,239)],"#BB4F3F")
        d.rectangle((x-42,281,x+42,292),base)
        x,y = 182+n*96, 593+int(19*math.sin(n))
        d.polygon([(x-114,y),(x+110,y),(x+65,y+48),(x-64,y+48)],"#9E4B39")
        d.line((x-110,y,x+110,y),gold,9)
        d.line((x,y,x,y-193),base,6)
        d.polygon([(x-8,y-180),(x-95,y-16),(x-8,y-16)],paper)
        if n!=2:
            d.polygon([(x+8,y-149),(x+89,y-19),(x+8,y-19)],gold)
        d.polygon([(x,y-194),(x+57,y-180),(x,y-165)],"#E35437")
        oval(x+70,y-8,10,13,paper if n>=3 else base)
        if n==4:
            for a,b in [(385,245),(452,204),(310,270)]:
                for j in (-1,1):
                    d.line([(a,b),(a+19*j,b-14),(a+38*j,b-10)],base,5)
    else:
        hill(533,54,n*.65,mix(base,"#A4CA95",.45))
        for i in range(21):
            x = rng.choice([rng.randrange(260),rng.randrange(940,1200)])
            y = 580
            size = rng.randrange(80,320)
            for j in range(3):
                top = y-size+j*size*.22
                span = size*(.17+.04*j)
                d.polygon([(x,top),(x-span,top+size*.57),(x+span,top+size*.57)],mix(base,sky,i/35))
        hill(626,23,n,mix(base,"#91B679",.7))
        x,y = 335+108*n,580
        if theme==0:
            oval(x-45,y+5,24,23,paper)
            oval(x,y,47,57,paper)
            for j in (-1,1):
                oval(x+17*j,y-104,13,55,paper)
                oval(x+17*j,y-105,6,38,"#ECA48D")
            oval(x+4,y-58,50,43,paper)
            oval(x+30,y-63,5,6,base)
            oval(x+23,y-48,10,6,"#F0AD95")
            oval(x+51,y-56,5,4,base)
            d.polygon([(x,y-28),(x-130,y-5*n),(x-103,y+14),(x-136,y+33),(x,y-9)],"#D36546")
            oval(x,y-24,43,11,"#ED8351")
        else:
            a=x-102 if n in (2,3) else 250
            d.rounded_rectangle((a-34,418,a+34,629),30,paper)
            d.pieslice((a-205,298,a+205,555),180,360,"#C65140")
            for dx,dy,r in [(-135,394,15),(-62,341,23),(29,381,27),(101,360,12),(146,399,14)]:
                oval(a+dx,dy,r,r,paper)
            oval(x,y,60,43,gold)
            oval(x+28,y-52,43,43,gold)
            oval(x+76,y-46,22,8,"#EB7537")
            oval(x+43,y-60,5,6,base)
            oval(x-13,y-4,34,20,"#FFDE87")
            if n<=3:
                for _ in range(350//n):
                    a,b=rng.randrange(W),rng.randrange(500)
                    d.line((a,b,a-8,b+22),"#C6E3E7",2)

    d = ImageDraw.Draw(fg)
    hill(714,35,n,base)
    if theme==1:
        for i in range(35):
            x,y=rng.randrange(W),rng.randrange(745,800)
            d.arc((x-75,y-20,x+75,y+12),185,339,mix(base,sky,.65),4)
    else:
        for i in range(130):
            a = rng.randrange(W)
            b = rng.randrange(480 if abs(a-600)>410 else 675,790)
            c = mix(base,"#9FCA8D",rng.random()*.75)
            d.line((a,b,a+25,H),c,4)
            for j in (-1,1):
                d.polygon([(a+10,b+65),(a+45*j,b+27),(a+30*j,b+63)],c)
            if i%(6-n)==0:
                for t in range(5):
                    oval(a+10*math.cos(t*1.257),b+10*math.sin(t*1.257),7,7,paper if i%3 else gold)
                oval(a,b,5,5,"#EF8947")
    depth = Image.linear_gradient("L").resize((W,H)).point(lambda v: v*.35)
    grain = np.random.default_rng(n+theme*10).normal(0,3,(H,W,1)).astype("int16")
    for i,(name,layer) in enumerate(zip(LAYERS,(bg,mg,fg))):
        if i:
            depth.paste(155 if i==1 else 242,mask=layer.getchannel("A"))
        rgb = np.asarray(layer.convert("RGB")) + grain
        result = Image.fromarray(rgb.clip(0,255).astype("uint8"))
        if i:
            result.putalpha(layer.getchannel("A"))
        result.save(directory / f"p{n}_{name}.png")
    depth.filter(ImageFilter.GaussianBlur(3)).save(directory / f"p{n}_depth.png")
    return dict(bg=sky,accent=gold)


def build(root):
    root.mkdir(parents=True,exist_ok=True)
    for theme,(key,(title,label,texts)) in enumerate(STORIES.items()):
        target = root / key
        if target.exists():
            print("保留已有目录",target)
            continue
        with tempfile.TemporaryDirectory(dir=root.parent) as tmp:
            folder = Path(tmp) / key
            layers = folder / "layers"
            layers.mkdir(parents=True)
            pages = []
            for n,(stage,text) in enumerate(zip(STAGES,texts),1):
                palette = draw_page(layers,theme,n)
                va = dict(valence=[.21,.38,.61,.86][n-1],arousal=[
                    [.85,.61,.39,.32],[.2,.25,.43,.56],[.63,.44,.41,.64]][theme][n-1])
                pages.append(dict(page=n,stage=stage,text=text,palette=palette,emotion_va=va))
            save_book(folder,title,label,pages,"presets")
            folder.rename(target)
            print("已生成",target)


if __name__ == "__main__":
    build(ASSETS / "presets")
