# Prints a Figma SVG export as a readable spec: groups, text (y, x, size/weight, colour, anchor, text),
# rects (position, size, corners, fill, stroke) and icon shapes. Read-only. Run it with python3 -I on
# the export files: python3 -I svgspec.py "<dir>/C08 Account/Log in__Default__Mobile.svg"
import sys, re, xml.etree.ElementTree as ET
NS='{http://www.w3.org/2000/svg}'
def walk(el, depth, out):
    tag=el.tag.replace(NS,'')
    if tag=='metadata': return
    a=el.attrib; ind='  '*depth
    if tag=='g':
        out.append(f"{ind}[{a.get('id','g')}]")
    elif tag=='text':
        t=''.join(el.itertext()).strip()
        out.append(f"{ind}T y{float(a.get('y',0)):.0f} x{float(a.get('x',0)):.0f} {a.get('font-size')}/{a.get('font-weight')} {a.get('fill')} {a.get('text-anchor','')[0:1]} «{t}»")
    elif tag=='rect':
        out.append(f"{ind}R {a.get('id','')} {float(a.get('x',0)):.0f},{float(a.get('y',0)):.0f} {float(a.get('width',0)):.0f}x{float(a.get('height',0)):.0f} rx{a.get('rx','0')} fill{a.get('fill')} stroke{a.get('stroke','-')}")
    elif tag in ('circle','path','line','ellipse','polygon','polyline'):
        out.append(f"{ind}{tag} fill{a.get('fill','-')} stroke{a.get('stroke','-')}" + (f" r{a.get('r')} c{a.get('cx')},{a.get('cy')}" if tag=='circle' else ''))
    for c in el: walk(c, depth+(1 if tag=='g' else 0), out)
for path in sys.argv[1:]:
    root=ET.parse(path).getroot()
    out=[]; walk(root,0,out)
    # collapse consecutive identical icon-path lines
    res=[]; 
    for l in out:
        if res and l.strip().startswith('path') and res[-1].split(' x')[0]==l.split(' x')[0] and res[-1].strip().startswith('path'): continue
        res.append(l)
    print('=====', path.split('/')[-1], root.attrib.get('width'),'x',root.attrib.get('height'))
    print('\n'.join(res))
