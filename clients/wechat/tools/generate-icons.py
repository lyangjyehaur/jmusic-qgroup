"""Build small antialiased native PNG icons without third-party dependencies."""
from pathlib import Path
import math, struct, zlib
ROOT=Path(__file__).resolve().parents[1]/'miniprogram/assets/icons'
ROOT.mkdir(parents=True,exist_ok=True)
SCALE=6

def icon(name, paths, circles=(), color=(101,105,113)):
    size=144; alpha=bytearray(size*size)
    def segment(a,b):
        ax,ay=a[0]*SCALE,a[1]*SCALE; bx,by=b[0]*SCALE,b[1]*SCALE
        dx,dy=bx-ax,by-ay; den=dx*dx+dy*dy; radius=0.9*SCALE
        for y in range(max(0,int(min(ay,by)-radius-1)),min(size,int(max(ay,by)+radius+2))):
            for x in range(max(0,int(min(ax,bx)-radius-1)),min(size,int(max(ax,bx)+radius+2))):
                t=max(0,min(1,((x+.5-ax)*dx+(y+.5-ay)*dy)/den)) if den else 0
                if (x+.5-ax-t*dx)**2+(y+.5-ay-t*dy)**2<=radius**2: alpha[y*size+x]=255
    for path in paths:
        for a,b in zip(path,path[1:]): segment(a,b)
    for cx,cy,r in circles:
        pts=[(cx+r*math.cos(i*math.tau/64),cy+r*math.sin(i*math.tau/64)) for i in range(65)]
        for a,b in zip(pts,pts[1:]):segment(a,b)
    rgba=bytearray()
    for y in range(72):
        rgba.append(0)
        for x in range(72):
            a=sum(alpha[(y*2+dy)*size+x*2+dx] for dy in range(2) for dx in range(2))//4
            rgba.extend((*color,a))
    def chunk(t,data):return struct.pack('>I',len(data))+t+data+struct.pack('>I',zlib.crc32(t+data)&0xffffffff)
    data=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',72,72,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(rgba,9))+chunk(b'IEND',b'')
    (ROOT/(name+'.png')).write_bytes(data)

shapes={
 'calendar':([[(5,5),(19,5),(21,7),(21,20),(3,20),(3,7),(5,5)],[(7,3),(7,7)],[(17,3),(17,7)],[(3,10),(21,10)],[(7,14),(9,14)],[(14,14),(16,14)]],[]),
 'music':([[(7,17),(7,5),(19,3),(19,15)],[(7,8),(19,6)]],[(4.5,17,2.5),(16.5,15,2.5)]),
 'people':([[(2,20),(2,18),(4,15),(8,14),(12,15),(14,18),(14,20)],[(16,14),(20,15),(22,18),(22,20)]],[(8,7,4),(18,8,3)]),
 'person':([[(3,21),(4,17),(7,14),(17,14),(20,17),(21,21)]],[(12,7,4)]),
 'search':([[(16,16),(21,21)]],[(10.5,10.5,6.5)]),
 'filter':([[(3,5),(21,5)],[(6,12),(18,12)],[(9,19),(15,19)]],[]),
 'pin':([[(6.4,14),(12,21),(17.6,14),(19,10),(18,6),(15,3),(9,3),(6,6),(5,10),(6.4,14)]],[(12,9,2.2)]),
 'chevron':([[(9,5),(16,12),(9,19)]],[]),
 'inbox':([[(5,4),(19,4),(22,17),(22,20),(2,20),(2,17),(5,4)],[(3,15),(8,15),(10,18),(14,18),(16,15),(21,15)]],[]),
 'edit':([[(14,5),(19,10),(8,21),(3,21),(3,16),(17,2),(22,7),(19,10)],[(3,21),(8,21)]],[]),
 'draft':([[(14,3),(4,3),(4,21),(20,21),(20,9),(14,3),(14,9),(20,9)],[(8,13),(16,13)],[(8,17),(14,17)]],[]),
 'settings':([[(9,3),(15,3),(16,6),(19,7),(22,10),(20,13),(20,17),(16,18),(15,21),(9,21),(8,18),(4,17),(4,13),(2,10),(5,7),(8,6),(9,3)]],[(12,12,3)]),
 'disc':([],[(12,12,9),(12,12,2.5)]),
 'anime':([[(3,5),(21,5),(21,18),(3,18),(3,5)],[(8,21),(16,21)],[(10,9),(15,12),(10,15),(10,9)]],[]),
 'plus':([[(12,4),(12,20)],[(4,12),(20,12)]],[]),
 'more':([] ,[(5,12,.8),(12,12,.8),(19,12,.8)]),
 'share':([[(12,15),(12,2)],[(7,7),(12,2),(17,7)],[(5,11),(3,11),(3,21),(21,21),(21,11),(19,11)]],[]),
 'clock':([[(12,6),(12,12),(16,14)]],[(12,12,9)]),
 'check':([[(5,12),(10,17),(20,6)]],[]),
}
for name,(paths,circles) in shapes.items():
    icon(name,paths,circles)
    if name in ('calendar','music','people','person'):icon(name+'-active',paths,circles,(18,105,73))
print(f'Generated {len(list(ROOT.glob("*.png")))} icons')
