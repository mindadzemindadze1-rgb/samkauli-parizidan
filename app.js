'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CATS={all:'ყველა',heels:'მაღალქუსლიანი',boots:'ჩექმა და ბოტილიონი',low:'დაბალი',sport:'სპორტული',open:'ღია',ballet:'ბალეტკა და მოკასინი',other:'სხვა'};
const COLOURS=[['all','ყველა ფერი','#fff'],['black','შავი','#111'],['white','თეთრი','#fff'],['beige','ბეჟი / ნიუდი','#d9c3a5'],['brown','ყავისფერი','#7b4a2b'],['grey','ნაცრისფერი','#888'],['red','წითელი','#c00'],['pink','ვარდისფერი','#f2a7bb'],['orange','ნარინჯისფერი','#e67e22'],['yellow','ყვითელი','#f1c40f'],['green','მწვანე','#2e7d32'],['blue','ლურჯი','#2456a6'],['purple','იისფერი','#7d3c98'],['metallic','მეტალიკი','#c0c0c0'],['multicolor','მრავალფერიანი','linear-gradient(90deg,red,orange,yellow,green,blue)'],['unknown','ფერი არ წერია','#ddd']];
const BLOB_BASE='https://muse.ai/s/p-exsac-melebis-shida-saiti-parizidan-ul7bhxkxsaxpvm/5ewp7q2J_W5dVuRDJMA1d3hGVUKOcywCmQzPnQ0I7QE/blobs/';
const PAGE=48,STEP=96,TOTAL=3681,V='?v=3';
let all=[],cat='all',colour='all',shown=PAGE,loadedParts=0,failedParts=0;
/* Small resized copy first (fast on phone), then original, then the
   internal-site photo, then its resized copy. Any step may fail safely. */
const thumb=u=>'https://images.weserv.nl/?url='+encodeURIComponent(u.replace(/^https?:\/\//,''))+'&w=480&q=75&output=jpg';
function imgSrcs(p){
 const blob=p.imageBlob?(p.imageBlob.startsWith('http')?p.imageBlob:BLOB_BASE+p.imageBlob):'';
 const list=[];
 if(p.imageUrl)list.push(thumb(p.imageUrl),p.imageUrl);
 if(blob)list.push(thumb(blob),blob);
 return [...new Set(list)];
}
window.__imgErr=function(img){
 const rest=(img.dataset.srcs||'').split('\n').filter(Boolean);
 if(rest.length){img.dataset.srcs=rest.slice(1).join('\n');img.src=rest[0];}
 else{const d=document.createElement('div');d.className='noimg';d.textContent='ფოტო არ არის';img.replaceWith(d);}
};
function filtered(){
 const q=$('q').value.trim().toLowerCase().replace(/^#/,'');
 const list=all.filter(p=>(cat==='all'||p.category===cat)&&(colour==='all'||p.colorGroup===colour)&&(!q||String(p.modelNo)===q||((p.brand||'')+' '+(p.name||'')+' '+(p.store||'')+' '+(p.color||'')).toLowerCase().includes(q)));
 const s=$('sort').value,heel=p=>p.heelCm==null?999:p.heelCm;
 const by={'new':(a,b)=>b.modelNo-a.modelNo,'no':(a,b)=>a.modelNo-b.modelNo,
 'heel-asc':(a,b)=>heel(a)-heel(b)||a.modelNo-b.modelNo,'heel-desc':(a,b)=>(b.heelCm??-1)-(a.heelCm??-1),
 'colour':(a,b)=>COLOURS.findIndex(c=>c[0]===a.colorGroup)-COLOURS.findIndex(c=>c[0]===b.colorGroup)||a.modelNo-b.modelNo,
 'price-asc':(a,b)=>(a.priceEur??1e9)-(b.priceEur??1e9),'price-desc':(a,b)=>(b.priceEur??-1)-(a.priceEur??-1),
 'discount':(a,b)=>(b.discountPct||0)-(a.discountPct||0)}[s]||((a,b)=>b.modelNo-a.modelNo);
 return list.sort(by);
}
function card(p,i){
 const srcs=imgSrcs(p);
 const img=srcs.length?`<img src="${esc(srcs[0])}" data-srcs="${esc(srcs.slice(1).join('\n'))}" alt="${esc((p.brand||'')+' '+(p.name||''))}" loading="${i<6?'eager':'lazy'}" decoding="async" referrerpolicy="no-referrer" onerror="__imgErr(this)">`:'<div class="noimg">ფოტო არ არის</div>';
 return `<article class="card"><div class="ph"><span class="no">#${p.modelNo}</span>${p.discountPct?`<span class="disc">-${p.discountPct}%</span>`:''}${img}</div>
 <div class="pad"><div class="brand">${esc(p.brand)}</div><div class="name">${esc(p.name)}</div>
 <div class="meta">${esc(CATS[p.category]||p.category||'')} · ${esc(p.colorLabel||p.color||'')}${p.heelCm!=null?' · ქუსლი '+p.heelCm+' სმ':''}</div>
 ${p.sizes?`<div class="meta">ზომები: ${esc(p.sizes)}</div>`:''}
 <div class="price">${p.priceEur??''} €${p.oldPriceEur?`<span class="old">${p.oldPriceEur} €</span>`:''}</div>
 <a class="store" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.store)} ↗</a></div></article>`;
}
function render(){
 if(!all.length)return;
 const list=filtered();
 $('status').textContent=list.length+' მოდელი'+(loadedParts<4?' · დანარჩენი იტვირთება…':'');
 $('grid').innerHTML=list.slice(0,shown).map(card).join('');
 $('more').hidden=shown>=list.length;
}
function chips(el,items,cur,set){
 el.innerHTML=items.map(([k,label,dot,count])=>`<button data-k="${k}" class="${k===cur?'active':''}">${dot?`<span class="dot" style="background:${dot}"></span>`:''}${label}${count!=null?' ('+count+')':''}</button>`).join('');
 el.querySelectorAll('button').forEach(b=>b.onclick=()=>{set(b.dataset.k);shown=PAGE;buildChips();render();window.scrollTo({top:0,behavior:'smooth'});});
}
function buildChips(){
 chips($('cats'),Object.entries(CATS).map(([k,v])=>[k,v,null,k==='all'?all.length:all.filter(p=>p.category===k).length]),cat,v=>cat=v);
 chips($('colours'),COLOURS.map(([k,v,d])=>[k,v,d,k==='all'?all.length:all.filter(p=>p.colorGroup===k).length]),colour,v=>colour=v);
}
function stats(){
 const done=loadedParts+failedParts>=4;
 $('stats').textContent=all.length+' / '+TOTAL+' მოდელი · '+all.filter(p=>p.imageUrl||p.imageBlob).length+' ფოტოთი'+(done?' · ნომრები #1–#'+TOTAL:' · იტვირთება…');
 if(done&&failedParts){$('status').textContent='ნაწილი ვერ ჩაიტვირთა — განაახლე გვერდი.';$('retry').hidden=false;}
}
async function fetchPart(i,tries=3){
 for(let t=0;t<tries;t++){
  try{
   const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),20000);
   const r=await fetch('shoes/shoes-part'+i+'.json'+V,{signal:ctl.signal});
   clearTimeout(timer);
   if(!r.ok)throw new Error(r.status);
   const d=await r.json();
   return Array.isArray(d)?d:d.products;
  }catch(e){if(t===tries-1)throw e;await new Promise(res=>setTimeout(res,800*(t+1)));}
 }
}
async function load(){
 /* Newest models are in part 1: show them as soon as it lands,
    the rest streams in behind without blocking the first screen. */
 for(const i of [1,2,3,4]){
  try{const rows=await fetchPart(i);all=all.concat(rows);loadedParts++;}
  catch(e){failedParts++;}
  stats();buildChips();render();
  if(i===1&&all.length)$('status').textContent=filtered().length+' მოდელი · დანარჩენი იტვირთება…';
 }
 stats();buildChips();render();
}
$('q').oninput=()=>{shown=PAGE;render();};
$('sort').onchange=()=>{shown=PAGE;render();};
$('more').onclick=()=>{shown+=STEP;render();};
$('retry').onclick=()=>location.reload();
if('IntersectionObserver' in window){
 new IntersectionObserver(es=>{if(es[0].isIntersecting&&!$('more').hidden){shown+=STEP;render();}},{rootMargin:'600px'}).observe($('more'));
}
load();
