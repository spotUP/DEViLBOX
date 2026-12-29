from PIL import Image,ImageDraw,ImageFont
import sys
out=sys.argv[1]; items=[a.split('=',1) for a in sys.argv[2:]]
ims=[(l,Image.open(p).convert('RGB')) for l,p in items]
h=1400
ims=[(l,i.resize((int(i.width*h/i.height),h))) for l,i in ims]
W=sum(i.width for _,i in ims)+30*(len(ims)+1)
c=Image.new('RGB',(W,h+110),(240,240,240)); d=ImageDraw.Draw(c)
try: f=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',44)
except Exception: f=ImageFont.load_default(44)
x=30
for l,i in ims:
    d.text((x,25),l,fill=(0,0,0),font=f); c.paste(i,(x,90)); x+=i.width+30
c.save(out)
