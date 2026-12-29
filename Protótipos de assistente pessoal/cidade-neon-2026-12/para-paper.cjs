// Converte o protótipo navegável em uma tela parada por arquivo, no formato que o Paper importa:
// estilo só inline, texto sem mistura de estilos, desenhos em SVG, sem script, grid ou pseudo-elemento.
// Uso: node para-paper.cjs [filtro] [--fotos pasta]
const path=require("path"),fs=require("fs");
const web=path.resolve(__dirname,"../../web");
const achar=()=>{const d=path.join(web,"node_modules/.pnpm"),n=fs.readdirSync(d).find(x=>x.startsWith("playwright-core@"));return require(path.join(d,n,"node_modules/playwright-core"))};
const cache=path.join(process.env.HOME,".cache/ms-playwright"),nav=fs.readdirSync(cache).filter(x=>x.startsWith("chromium_headless_shell-")).sort().pop();
const exe=path.join(cache,nav,"chrome-headless-shell-linux64/chrome-headless-shell");
const APP="file://"+encodeURI(path.join(__dirname,"App-Completo.html")),OUT=path.join(__dirname,"paper");
const TELAS=require("./telas.cjs");
const arg=process.argv.slice(2),fi=arg.indexOf("--fotos"),FOTOS=fi>=0?arg.splice(fi,2)[1]:null,filtro=arg[0]||"";

function converte(){
  const fone=document.querySelector("#fone"),avisos=new Set,r1=n=>Math.round(n*100)/100;
  const hexa=c=>c;
  const esc=s=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const F=fone.getBoundingClientRect();
  const visivel=e=>{const c=getComputedStyle(e),r=e.getBoundingClientRect();if(c.display==="none"||c.visibility==="hidden"||+c.opacity===0)return false;
    if(c.display==="contents")return true;if(r.width<=1.5&&r.height<=1.5)return false;
    if(r.right<=F.left||r.left>=F.right||r.bottom<=F.top||r.top>=F.bottom)return false;return r.width>0&&r.height>0||e.children.length>0};
  const cx=e=>{const c=getComputedStyle(e),s={};
    if(c.backgroundColor!=="rgba(0, 0, 0, 0)")s["background-color"]=hexa(c.backgroundColor);
    if(c.backgroundImage!=="none"){s["background-image"]=c.backgroundImage;avisos.add("fundo com imagem: "+c.backgroundImage.slice(0,60))}
    for(const l of["top","right","bottom","left"])if(parseFloat(c[`border-${l}-width`])>0&&c[`border-${l}-style`]!=="none")s[`border-${l}`]=`${c[`border-${l}-width`]} ${c[`border-${l}-style`]} ${c[`border-${l}-color`]}`;
    if(s["border-top"]&&["right","bottom","left"].every(l=>s["border-"+l]===s["border-top"])){const v=s["border-top"];for(const l of["top","right","bottom","left"])delete s["border-"+l];s.border=v}
    if(c.borderRadius!=="0px")s["border-radius"]=c.borderRadius;
    if(c.boxShadow!=="none")s["box-shadow"]=c.boxShadow;
    if(+c.opacity<1)s.opacity=c.opacity;
    if(c.outlineStyle!=="none"&&parseFloat(c.outlineWidth)>0){s.outline=`${c.outlineWidth} ${c.outlineStyle} ${c.outlineColor}`;s["outline-offset"]=c.outlineOffset}
    if(c.overflowX!=="visible"&&e!==fone&&e.id!=="rola")s.overflow="hidden";
    if(c.transform!=="none"&&!/^matrix\(1, 0, 0, 1,/.test(c.transform))avisos.add("transform em "+(e.className||e.tagName)+" "+c.transform);
    return s};
  const tx=e=>{const c=getComputedStyle(e),s={"font-family":c.fontFamily.split(",")[0].replace(/"/g,"'")+", sans-serif","font-size":c.fontSize,"font-weight":c.fontWeight,color:c.color,"line-height":c.lineHeight==="normal"?r1(parseFloat(c.fontSize)*1.4)+"px":c.lineHeight};
    if(c.letterSpacing!=="normal"&&c.letterSpacing!=="0px")s["letter-spacing"]=c.letterSpacing;
    if(["center","right","end"].includes(c.textAlign))s["text-align"]=c.textAlign==="end"?"right":c.textAlign;
    if(c.textDecorationLine!=="none")s["text-decoration"]=c.textDecorationLine;
    if(c.textTransform!=="none")s["text-transform"]=c.textTransform;
    if(c.fontVariantNumeric!=="normal")s["font-variant-numeric"]=c.fontVariantNumeric;return s};
  const st=o=>Object.entries(o).map(([k,v])=>`${k}:${v}`).join(";").replace(/"/g,"'");
  // Texto: uma caixa por nó, medida linha a linha.
  const texto=(ns,e)=>{const g=document.createRange();g.setStartBefore(ns[0]);g.setEndAfter(ns[ns.length-1]);const rs=[...g.getClientRects()].filter(r=>r.width>0);if(!rs.length)return null;
    const lh=(()=>{const c=getComputedStyle(e);return c.lineHeight==="normal"?null:parseFloat(c.lineHeight)})();
    const linhas=[];for(const r of rs){const m=(r.top+r.bottom)/2,l=linhas.find(l=>Math.abs(l.m-m)<Math.max(4,r.height*.45));if(l){l.a=Math.min(l.a,r.left);l.b=Math.max(l.b,r.right)}else linhas.push({m,a:r.left,b:r.right,h:r.height})}
    const h=lh||linhas[0].h,top=linhas[0].m-h/2,s=tx(e);s["line-height"]=r1(h)+"px";
    let left=Math.min(...linhas.map(l=>l.a)),right=Math.max(...linhas.map(l=>l.b));
    const t=ns.map(n=>n.nodeType===3?n.data:n.tagName==="BR"?"\n":n.textContent).join("").split("\n").map(x=>x.replace(/\s+/g," ").trim());
    const quebra=ns.some(n=>n.tagName==="BR");const cont=(quebra?t:[t.join(" ").trim()]).filter(Boolean).map(esc).join("<br>");
    if(!cont)return null;
    if(linhas.length===1)s["white-space"]="nowrap";else{const p=e.getBoundingClientRect(),c=getComputedStyle(e),pl=p.left+parseFloat(c.paddingLeft)+parseFloat(c.borderLeftWidth),pr=p.right-parseFloat(c.paddingRight)-parseFloat(c.borderRightWidth);if(getComputedStyle(e).display!=="inline"&&pl<=left+1&&pr>=right-1){left=pl;right=pr}s.width=Math.ceil(right-left+.5)+"px"}
    return{r:{left,right,top,bottom:top+h*linhas.length},f:x=>`<div style="${st({...s,...x})}">${cont}</div>`,t:1}};
  const desenho=(c,nome)=>{const w=c.width,h=c.height,d=c.getContext("2d").getImageData(0,0,w,h).data,m=new Map;
    for(let y=0;y<h;y++)for(let x=0;x<w;){const i=(y*w+x)*4,k=d[i]<<24|d[i+1]<<16|d[i+2]<<8|d[i+3];let a=x+1;while(a<w){const j=(y*w+a)*4;if((d[j]<<24|d[j+1]<<16|d[j+2]<<8|d[j+3])!==k)break;a++}
      if(d[i+3]>0){const cor="#"+[d[i],d[i+1],d[i+2]].map(v=>v.toString(16).padStart(2,"0")).join("")+(d[i+3]<255?"|"+r1(d[i+3]/255):"");m.has(cor)||m.set(cor,new Map);const M=m.get(cor),z=x+","+(a-x),u=M.get(z);u&&u[u.length-1][1]===y?u[u.length-1][1]=y+1:u?u.push([y,y+1]):M.set(z,[[y,y+1]])}x=a}
    return`viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" preserveAspectRatio="none">`+[...m].map(([cor,M])=>{const[f,o]=cor.split("|");return`<path fill="${f}"${o?` fill-opacity="${o}"`:""} d="${[...M].map(([z,u])=>{const[x,l]=z.split(",");return u.map(([a,b])=>`M${x} ${a}h${l}v${b-a}h-${l}z`).join("")}).join("")}"/>`}).join("")};
  const nomeia=e=>e.getAttribute("aria-label")||{h2:"Título",h3:"Seção",nav:"Abas",ul:"Lista",li:"Item",button:"Botão",small:"Detalhe"}[e.tagName.toLowerCase()]||"";
  const pseudo=(e,q)=>{const c=getComputedStyle(e,q);if(c.content==="none"||c.content==="normal"||c.display==="none"||+c.opacity===0)return null;const w=parseFloat(c.width),h=parseFloat(c.height),p=e.getBoundingClientRect(),tem=c.backgroundColor!=="rgba(0, 0, 0, 0)"||parseFloat(c.borderTopWidth)>0&&c.borderTopStyle!=="none"||parseFloat(c.borderLeftWidth)>0&&c.borderLeftStyle!=="none";
    if(!tem){c.content!=='""'&&avisos.add("pseudo com texto em "+e.className+" "+c.content);return null}
    if(c.position!=="absolute"){if([...e.childNodes].some(n=>n.nodeType===1&&visivel(n)||n.nodeType===3&&n.data.trim())){avisos.add("pseudo no fluxo em "+(e.className||e.tagName+"<"+e.parentNode.className));return null}const pc=getComputedStyle(e),meio=/grid|flex/.test(pc.display)&&(pc.justifyContent==="center"||pc.justifyItems==="center"||pc.placeItems.includes("center"))||c.marginLeft===c.marginRight&&parseFloat(c.marginLeft)>0,mv=c.transform.match(/matrix\(1, 0, 0, 1, ([-\d.]+), ([-\d.]+)\)/)||[0,0,0],mt=parseFloat(c.marginTop)||0,l=meio?(p.left+p.right-w)/2:p.left+parseFloat(pc.paddingLeft)+(parseFloat(c.marginLeft)||0)+ +mv[1],t=pc.alignItems==="center"?(p.top+p.bottom-h)/2:p.top+parseFloat(pc.paddingTop)+mt+ +mv[2];const s={"background-color":c.backgroundColor,width:r1(w)+"px",height:r1(h)+"px"};if(c.borderRadius!=="0px")s["border-radius"]=c.borderRadius;return{abs:1,z:0,r:{left:l,top:t,right:l+w,bottom:t+h},f:x=>`<div style="${st({...s,...x})}"></div>`}}
    const pc=getComputedStyle(e);let l=p.left+parseFloat(pc.borderLeftWidth)+parseFloat(c.left),t=p.top+parseFloat(pc.borderTopWidth)+parseFloat(c.top);const m=c.transform.match(/matrix\(1, 0, 0, 1, ([-\d.]+), ([-\d.]+)\)/);if(m){l+=+m[1];t+=+m[2]}
    const s={"background-color":c.backgroundColor,width:r1(w)+"px",height:r1(h)+"px"};if(c.borderRadius!=="0px")s["border-radius"]=c.borderRadius;if(parseFloat(c.borderTopWidth)>0)s.border=`${c.borderTopWidth} ${c.borderTopStyle} ${c.borderTopColor}`;
    return{abs:1,z:+c.zIndex||0,r:{left:l,top:t,right:l+w,bottom:t+h},f:x=>`<div style="${st({...s,...x})}"></div>`}};
  const itens=e=>{const o=[];const inl=n=>n.nodeType===3||n.nodeType===1&&(n.tagName==="BR"||getComputedStyle(n).display==="inline"&&!["svg","CANVAS","IMG","INPUT"].includes(n.tagName)&&![...n.querySelectorAll("*")].some(k=>k.tagName!=="BR"&&getComputedStyle(k).display!=="inline"));
    const flex=/flex|grid/.test(getComputedStyle(e).display);let run=[];
    const fecha=()=>{if(!run.length)return;const ns=run;run=[];if(!ns.some(n=>n.textContent.trim()))return;
      const el=ns.filter(n=>n.nodeType===1&&n.tagName!=="BR"),enf=el.some(n=>{const c=getComputedStyle(n);return c.backgroundColor!=="rgba(0, 0, 0, 0)"||parseFloat(c.borderBottomWidth)>0||parseFloat(c.paddingLeft)>0});
      const g=document.createRange();g.setStartBefore(ns[0]);g.setEndAfter(ns[ns.length-1]);const ys=new Set([...g.getClientRects()].filter(r=>r.width>0).map(r=>Math.round((r.top+r.bottom)/16)));
      if(!el.length||(el.length===1&&ns.every(n=>n===el[0]||!n.textContent.trim())&&!enf)){const alvo=el[0]||e;const t=texto(ns,alvo);t&&o.push(t);return}
      if(ys.size<=2||enf){for(const n of ns){if(!n.textContent.trim())continue;const t=n.nodeType===1?(enf?caixa(n):texto([n],n)):texto([n],e);t&&o.push(t)}return}
      const t=texto(ns,e);if(t){avisos.add("ênfase perdida em: "+ns.map(n=>n.textContent).join("").trim().slice(0,50));o.push(t)}};
    for(const n of e.childNodes){if(n.nodeType===8)continue;if(n.nodeType===3||!flex&&inl(n)){if(n.nodeType===1&&n.tagName!=="BR"&&!visivel(n))continue;run.push(n);if(flex)fecha();continue}
      fecha();if(n.nodeType!==1||!visivel(n))continue;if(getComputedStyle(n).display==="contents"){o.push(...itens(n));continue}const k=caixa(n);k&&o.push(k)}
    fecha();return o};
  const caixa=e=>{const c=getComputedStyle(e),R=e.getBoundingClientRect(),r={left:R.left,right:R.right,top:R.top,bottom:R.bottom},T=e.tagName.toLowerCase(),abs=c.position==="absolute"||c.position==="fixed",z=+c.zIndex||0,nm=e===fone?"":nomeia(e),ln=nm?` layer-name="${esc(nm.slice(0,60))}"`:"";
    const base={r,abs,z},dim={width:r1(R.width)+"px",height:r1(R.height)+"px"};
    if(T==="svg"){const k=e.cloneNode(true);k.removeAttribute("class");k.removeAttribute("aria-hidden");const a=[e,...e.querySelectorAll("*")],b=[k,...k.querySelectorAll("*")];b.forEach((n,i)=>{const q=getComputedStyle(a[i]);n.removeAttribute("style");n.removeAttribute("class");if(i){if(q.display==="none"){n.setAttribute("display","none");return}n.setAttribute("fill",q.fill);if(q.stroke!=="none"){n.setAttribute("stroke",q.stroke);n.setAttribute("stroke-width",q.strokeWidth)}if(+q.opacity<1)n.setAttribute("opacity",q.opacity)}});
      const vb=e.getAttribute("viewBox"),cor=c.backgroundColor!=="rgba(0, 0, 0, 0)"||parseFloat(c.paddingLeft)>0||c.borderTopStyle!=="none"&&parseFloat(c.borderTopWidth)>0,pad=cor?{padding:c.padding,...cx(e)}:{};
      return{...base,f:x=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${r1(R.width)}" height="${r1(R.height)}"${e.getAttribute("preserveAspectRatio")?` preserveAspectRatio="${e.getAttribute("preserveAspectRatio")}"`:""} style="${st({"flex-shrink":0,"box-sizing":"border-box",...dim,...pad,...x})}">${k.innerHTML}</svg>`}}
    if(T==="canvas"){const d=desenho(e);return{...base,f:x=>`<svg xmlns="http://www.w3.org/2000/svg" layer-name="Desenho" width="${r1(R.width)}" height="${r1(R.height)}" style="${st({"flex-shrink":0,...dim,...x})}" ${d}</svg>`}}
    const s=cx(e);
    if(["input","textarea","select"].includes(T)){if(["checkbox","radio","range"].includes(e.type))avisos.add("campo "+e.type);const v=T==="select"?e.selectedOptions[0]?.textContent:e.type==="password"&&e.value?"•".repeat(e.value.length):e.value||e.placeholder||"",q=tx(e);if(!e.value&&e.placeholder)q.color=getComputedStyle(e,"::placeholder").color;delete q["text-align"];
      return{...base,f:x=>`<div${ln||' layer-name="Campo"'} style="${st({"box-sizing":"border-box",display:"flex","align-items":T==="textarea"?"flex-start":"center","flex-shrink":0,padding:c.padding,...dim,...s,...x})}"><div style="${st({...q,"white-space":"nowrap"})}">${esc(v)}</div></div>`}}
    let its=itens(e);const pb=pseudo(e,"::before"),pa=pseudo(e,"::after");if(pb)its.unshift(pb);if(pa)its.push(pa);
    const bl=k=>parseFloat(c[`border${k}Width`])||0,I={left:r.left+bl("Left"),right:r.right-bl("Right"),top:r.top+bl("Top"),bottom:r.bottom-bl("Bottom")};
    const flu=its.filter(i=>!i.abs),so=its.filter(i=>i.abs).sort((a,b)=>a.z-b.z),W=i=>i.r.right-i.r.left,H=i=>i.r.bottom-i.r.top;
    const vazio=!Object.keys(s).length;
    if(vazio&&its.length===1&&!so.length&&e!==fone&&!nm&&its[0].t){const k=its[0];return{r:k.r,abs,z,f:k.f,t:1}}
    if(vazio&&!its.length)return null;
    let lay={},ext=new Map,col=flu.every((k,i)=>!i||k.r.top>=flu[i-1].r.bottom-1.5),lin=!col&&flu.every((k,i)=>!i||k.r.left>=flu[i-1].r.right-1.5);if(flu.length===1){col=false;lin=true}
    if(flu.length&&(col||lin)&&e!==fone){const a=col?"top":"left",b=col?"bottom":"right",ca=col?"left":"top",cb=col?"right":"bottom",g=flu.slice(1).map((k,i)=>k.r[a]-flu[i].r[b]),ig=g.length&&g.every(v=>Math.abs(v-g[0])<1&&v>-.6);
      const p0=flu[0].r[a]-I[a],pc=Math.min(...flu.map(k=>k.r[ca]))-I[ca],pc2=I[cb]-Math.max(...flu.map(k=>k.r[cb])),pz=I[b]-flu[flu.length-1].r[b];
      lay={display:"flex","flex-direction":col?"column":"row"};
      const mid=k=>(k.r[ca]+k.r[cb])/2,cen=flu.every(k=>Math.abs(mid(k)-(I[ca]+I[cb])/2)<1.2);
      const ini=flu.every(k=>Math.abs(k.r[ca]-I[ca]-pc)<1.2);
      lay["align-items"]=ini&&!cen?"flex-start":cen?"center":"flex-start";
      const P={[a]:Math.max(0,p0),[b]:col?Math.max(0,pz):0,[ca]:cen?0:Math.max(0,pc),[cb]:0};
      if(p0<-.6)ext.set(flu[0],{["margin-"+a]:r1(p0)+"px"});
      const pad=["top","right","bottom","left"].map(k=>r1(P[k])+"px");if(pad.some(v=>v!=="0px"))lay.padding=pad.join(" ");
      if(lin&&flu.length===2&&g[0]>20&&!ext.size){lay["justify-content"]="space-between";const pd=["top","right","bottom","left"].map(k=>r1(k==="right"?Math.max(0,pz):P[k])+"px");lay.padding=pd.join(" ")}else if(ig){if(g[0]>.4)lay.gap=r1(g[0])+"px"}else flu.slice(1).forEach((k,i)=>{if(Math.abs(g[i])>.4)ext.set(k,{["margin-"+a]:r1(g[i])+"px"})});
      if(!cen&&!ini)flu.forEach(k=>{const v=k.r[ca]-I[ca]-Math.max(0,pc);if(Math.abs(v)>.4)ext.set(k,{...ext.get(k),["margin-"+ca]:r1(v)+"px"})});
    }else if(flu.length){flu.forEach(k=>{k.abs=1});so.unshift(...flu)}
    if(so.length||e===fone)lay.position="relative";
    if(lin&&flu.length>1)flu.slice(0,-1).forEach(k=>{if(k.t)ext.set(k,{...ext.get(k),"min-width":r1(W(k))+"px"})});
    const pe=i=>i.abs?Math.sign(i.z):0,ord=its.slice().sort((p,q)=>pe(p)-pe(q)||(pe(p)?p.z-q.z:0));
    const dentro=ord.map(k=>k.f(k.abs?{position:"absolute",left:r1(k.r.left-I.left)+"px",top:r1(k.r.top-I.top)+"px"}:{"flex-shrink":0,...ext.get(k)})).join("\n");
    return{...base,f:x=>{const q={"box-sizing":"border-box",...dim,...lay,...s,...x};if(x.position==="absolute"&&lay.position)q.position="absolute";return`<div${ln} style="${st(q)}">${dentro}</div>`}}};
  const k=caixa(fone);return{html:k.f({overflow:"hidden",margin:0}),avisos:[...avisos],w:F.width,h:F.height}
}
module.exports={converte};
if(require.main===module)(async()=>{const pw=achar(),b=await pw.chromium.launch({executablePath:exe}),f=TELAS.filter(t=>filtro.split(",").some(x=>t.arq.startsWith(x))),fim=[];fs.mkdirSync(OUT,{recursive:true});FOTOS&&fs.mkdirSync(FOTOS,{recursive:true});
  await Promise.all([0,1].map(async()=>{const p=await b.newPage({viewport:{width:900,height:2600}}),q=await b.newPage({viewport:{width:390,height:2600}});p.on("pageerror",e=>console.log("ERRO",e.message));let t;
    while(t=f.shift()){await p.goto(APP+"?tela=hoje",{timeout:20000});await p.evaluate(()=>document.fonts.ready);await p.evaluate(a=>{const i=a.indexOf(":"),k=a.slice(0,i),v=a.slice(i+1);if(k==="s")Z.sit(v);else if(k==="ir"){lin0("hoje");pinta(1);Z.ir(v)}else if(k==="ent"){lin0("hoje");pinta(1);Z.ir("capa");Z.ent(v)}else if(k==="js")(0,eval)(v);else{lin0(v);pinta(1)}},t.acao);
      await p.waitForTimeout(t.espera||2200);
      await p.evaluate(()=>{document.activeElement?.blur();const f=document.querySelector("#fone"),r=document.querySelector("#rola");f.style.maxHeight="none";const h=f.offsetHeight+(r?r.scrollHeight-r.clientHeight:0);f.style.height=h+"px";if(r)r.scrollTop=0});await p.waitForTimeout(500);
      const o=await p.evaluate(converte);const cab=`<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8"><title>${t.nome}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jersey+15&family=Murecho:wght@400;500;600;700&display=swap"></head>\n<body style="margin:0">\n`;
      const corpo=o.html.replace("<div",`<div layer-name="${t.nome.replace(/"/g,"")}"`);fs.writeFileSync(path.join(OUT,t.arq+".html"),cab+corpo+"\n</body></html>\n");
      if(FOTOS){await p.locator("#fone").screenshot({path:path.join(FOTOS,t.arq+"-a.png")});await q.setContent(cab+corpo);await q.evaluate(()=>document.fonts.ready);await q.waitForTimeout(200);await q.locator("body>div").screenshot({path:path.join(FOTOS,t.arq+"-b.png")})}
      fim.push([t.arq,Math.round(o.h),Math.round(corpo.length/1024)+" KB",o.avisos])}}));
  await b.close();fim.sort((a,b)=>a[0]<b[0]?-1:1).forEach(l=>console.log(l[0],l[1],l[2],l[3].length?JSON.stringify(l[3]):""))})();
