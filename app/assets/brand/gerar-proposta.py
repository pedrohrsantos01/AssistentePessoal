# Gera os SVG da proposta de ícone/splash (issue 03) a partir dos tokens Holograma. Uso: python3 gerar-proposta.py proposta
import os,sys
out=sys.argv[1]
# Tokens: spec/11 Holograma (app/src/theme/tokens.ts palettes.holo)
DARK={'bg':'#04090F','surf':'#08141D','accent':'#63F5D8','bord':'#143D50','text':'#D7ECF5','dim':'#88AEBF'}
LIGHT={'bg':'#EDF4F4','surf':'#FFFFFF','accent':'#0B7A68','bord':'#C7DCDF','text':'#0B1B20','dim':'#4B6972'}
def motif(name,color,scale=1.0):
    # Drawn on a 1024 canvas centred at 512; kept inside a 600px circle (adaptive safe zone = 66% of 1024 ≈ 676).
    s=scale
    if name=='pulso':
        pts=[(-190,30),(-95,30),(-45,-95),(30,135),(95,-20),(190,-20)]
        d='M'+' L'.join(f'{512+x*s:.1f},{512+y*s:.1f}' for x,y in pts)
        return (f'<circle cx="512" cy="512" r="{265*s:.1f}" fill="none" stroke="{color}" stroke-width="{34*s:.1f}"/>'
                f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{40*s:.1f}" stroke-linecap="square" stroke-linejoin="miter"/>')
    if name=='colchetes':
        g=[]
        b=200*s;L=80*s;w=28*s
        for sx in (-1,1):
            for sy in (-1,1):
                x=512+sx*b;y=512+sy*b
                g.append(f'<path d="M{x:.1f},{y-sy*L:.1f} L{x:.1f},{y:.1f} L{x-sx*L:.1f},{y:.1f}" fill="none" stroke="{color}" stroke-width="{w:.1f}" stroke-linecap="square"/>')
        for i,(h) in enumerate((130,260,190)):
            x=512+(i-1)*95*s; hh=h*s
            g.append(f'<rect x="{x-24*s:.1f}" y="{512-hh/2:.1f}" width="{48*s:.1f}" height="{hh:.1f}" fill="{color}"/>')
        return ''.join(g)
def svg(body,size=1024,view=1024):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {view} {view}">{body}</svg>\n'
def write(name,content):
    open(os.path.join(out,name),'w').write(content)
for v in ('pulso','colchetes'):
    write(f'{v}-icon-1024.svg',svg(f'<rect width="1024" height="1024" fill="{DARK["bg"]}"/>'+motif(v,DARK['accent'])))
    write(f'{v}-adaptive-foreground.svg',svg(motif(v,DARK['accent'])))
    write(f'{v}-adaptive-background.svg',svg(f'<rect width="1024" height="1024" fill="{DARK["bg"]}"/>'))
    write(f'{v}-monochrome.svg',svg(motif(v,'#000000')))
    for mode,p in (('escuro',DARK),('claro',LIGHT)):
        write(f'{v}-splash-{mode}.svg',f'<svg xmlns="http://www.w3.org/2000/svg" width="360" height="760" viewBox="0 0 360 760"><rect width="360" height="760" fill="{p["bg"]}"/><g transform="translate(100,300) scale(0.15625)">{motif(v,p["accent"])}</g></svg>\n')
# Approval board
def tile(v,x,y,size,mask,p,label):
    sc=size/1024
    clip={'circulo':f'<circle cx="{size/2}" cy="{size/2}" r="{size/2}"/>','squircle':f'<rect width="{size}" height="{size}" rx="{size*0.3}"/>','quadrado':f'<rect width="{size}" height="{size}" rx="{size*0.04}"/>'}[mask]
    cid=f'c{v}{x}{y}'
    # adaptive icons are 108dp with 72dp visible: zoom 1.5 around centre to mimic the launcher crop
    return (f'<g transform="translate({x},{y})"><clipPath id="{cid}">{clip}</clipPath><g clip-path="url(#{cid})">'
            f'<rect width="{size}" height="{size}" fill="{DARK["bg"]}"/>'
            f'<g transform="translate({size/2},{size/2}) scale({sc*(1.5 if mask!="quadrado" else 1)}) translate(-512,-512)">{motif(v,DARK["accent"])}</g></g>'
            f'<text x="{size/2}" y="{size+22}" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="14" fill="{p["dim"]}">{label}</text></g>')
def board():
    parts=[]
    W=1400;H=1180
    parts.append(f'<rect width="{W}" height="{H}" fill="#F7F9FA"/>')
    parts.append(f'<text x="40" y="56" font-family="Chakra Petch, sans-serif" font-size="30" font-weight="600" fill="{LIGHT["text"]}">Ritmo — proposta de ícone e splash (issue 03, para aprovação)</text>')
    parts.append(f'<text x="40" y="88" font-family="Chakra Petch, sans-serif" font-size="16" fill="{LIGHT["dim"]}">Tokens Holograma: base #04090F, destaque #63F5D8 (contraste 14,8:1); claro #EDF4F4 / #0B7A68 (4,7:1). Até 2 variações.</text>')
    y0=130
    for row,(v,title) in enumerate((('pulso','A — Pulso: anel com batida/check'),('colchetes','B — Colchetes: ritmo em barras com cantos do Holograma'))):
        y=y0+row*520
        parts.append(f'<text x="40" y="{y+20}" font-family="Chakra Petch, sans-serif" font-size="22" font-weight="600" fill="{LIGHT["text"]}">{title}</text>')
        # launcher masks on dark and light wallpapers
        for col,(wall,wname) in enumerate(((DARK['surf'],'papel de parede escuro'),(LIGHT['bg'],'papel de parede claro'))):
            bx=40+col*330
            parts.append(f'<rect x="{bx}" y="{y+40}" width="310" height="200" rx="12" fill="{wall}"/>')
            parts.append(tile(v,bx+30,y+70,108,'circulo',LIGHT if col else DARK,'círculo'))
            parts.append(tile(v,bx+170,y+70,108,'squircle',LIGHT if col else DARK,'squircle'))
            parts.append(f'<text x="{bx+155}" y="{y+262}" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="14" fill="{LIGHT["dim"]}">{wname}</text>')
        # themed monochrome (Android 13+)
        bx=700
        for i,(bg,fg,lab) in enumerate((('#DCE8E6','#0B3D35','tema claro'),('#1B2B29','#B8F0E4','tema escuro'))):
            x=bx+i*140
            parts.append(f'<g transform="translate({x},{y+70})"><circle cx="54" cy="54" r="54" fill="{bg}"/><g transform="translate(54,54) scale({108/1024*1.5}) translate(-512,-512)">{motif(v,fg)}</g><text x="54" y="130" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="14" fill="{LIGHT["dim"]}">monocromático, {lab}</text></g>')
        # play store 512 (shown at 180)
        parts.append(tile(v,1000,y+50,180,'quadrado',LIGHT,'Play Store 512² (prévia 180)'))
        # splash dark/light
        for i,(p,lab) in enumerate(((DARK,'splash escuro'),(LIGHT,'splash claro'))):
            x=40+i*190
            parts.append(f'<g transform="translate({x},{y+290})"><rect width="160" height="200" rx="14" fill="{p["bg"]}" stroke="{LIGHT["bord"]}"/><g transform="translate(80,100) scale(0.09) translate(-512,-512)">{motif(v,p["accent"])}</g><text x="80" y="222" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="14" fill="{LIGHT["dim"]}">{lab}</text></g>')
        # full icon 1024 (shown at 200)
        parts.append(f'<g transform="translate(440,{y+290})"><rect width="200" height="200" fill="{DARK["bg"]}"/><g transform="scale({200/1024})">{motif(v,DARK["accent"])}</g><text x="100" y="222" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="14" fill="{LIGHT["dim"]}">ícone 1024² (prévia 200)</text></g>')
        # safe zone guide
        parts.append(f'<g transform="translate(700,{y+290})"><rect width="200" height="200" fill="{DARK["bg"]}"/><g transform="scale({200/1024})">{motif(v,DARK["accent"])}</g><circle cx="100" cy="100" r="{200*0.305:.1f}" fill="none" stroke="#FFB661" stroke-dasharray="4 4"/><text x="100" y="222" text-anchor="middle" font-family="Chakra Petch, sans-serif" font-size="14" fill="{LIGHT["dim"]}">zona segura 66 dp de 108 (tracejado)</text></g>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">{"".join(parts)}</svg>\n'
write('prancha-aprovacao.svg',board())
