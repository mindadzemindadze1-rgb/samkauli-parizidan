'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CATS={all:'ყველა',heels:'მაღალქუსლიანი',boots:'ჩექმა და ბოტილიონი',low:'დაბალი',sport:'სპორტული',open:'ღია',ballet:'ბალეტკა და მოკასინი',other:'სხვა'};
const COLOURS=[['all','ყველა ფერი','#fff'],['black','შავი','#111'],['white','თეთრი','#fff'],['beige','ბეჟი / ნიუდი','#d9c3a5'],['brown','ყავისფერი','#7b4a2b'],['grey','ნაცრისფერი','#888'],['red','წითელი','#c00'],['pink','ვარდისფერი','#f2a7bb'],['orange','ნარინჯისფერი','#e67e22'],['yellow','ყვითელი','#f1c40f'],['green','მწვანე','#2e7d32'],['blue','ლურჯი','#2456a6'],['purple','იისფერი','#7d3c98'],['metallic','მეტალიკი','#c0c0c0'],['multicolor','მრავალფერიანი','linear-gradient(90deg,red,orange,yellow,green,blue)'],['unknown','ფერი არ წერია','#ddd']];
const GENDERS=[['all','ყველა'],['women','ქალი'],['men','კაცი'],['girl','გოგო'],['boy','ბიჭი']];
function genderOf(p){
 if(p.gender)return p.gender;
 const t=((p.name||'')+' '+(p.url||'')+' '+(p.store||'')).toLowerCase();
 if(/garçon|garcon|\bboys?\b|junge|bambino|niño/.test(t))return 'boy';
 if(/\bfille\b|\bgirls?\b|mädchen|bambina|niña/.test(t))return 'girl';
 if(/\bhommes?\b|\bmens?\b|\bman\b|herren|uomo|hombre/.test(t))return 'men';
 if(/enfant|junior|\bkids?\b|bébé|bebe|baby/.test(t))return 'girl';
 return 'women';
}
const BLOB_BASE='https://muse.ai/s/p-exsac-melebis-shida-saiti-parizidan-ul7bhxkxsaxpvm/5ewp7q2J_W5dVuRDJMA1d3hGVUKOcywCmQzPnQ0I7QE/blobs/';
const PAGE=48,STEP=96,TOTAL=47731,PARTS=48,V='?v=2eff6c42';
let all=window.__FIRST48||[],cat='all',colour='all',brand='all',gender='all',mark='all',shown=PAGE,loadedParts=0,failedParts=0,dirty=false;
/* Star marking lives in this browser only (localStorage); the shared,
   permanent manual score is shoes/manual-overlay.json, written by Muse. */
const marked=new Set(JSON.parse(localStorage.getItem('parisStyleMarked')||'[]'));
const scoreOf=p=>p.totalScore??p.autoScore??-1;
function saveMarked(){localStorage.setItem('parisStyleMarked',JSON.stringify([...marked]));}
function paintStars(){document.querySelectorAll('.star').forEach(b=>{const on=marked.has(+b.dataset.no);b.classList.toggle('on',on);b.textContent=on?'★':'☆';});}
/* Small resized copy first (fast on phone), then original, then the
   internal-site photo, then its resized copy. Any step may fail safely. */
const thumb=u=>'https://images.weserv.nl/?url='+encodeURIComponent(u.replace(/^https?:\/\//,''))+'&w=320&q=70&output=jpg';
function imgSrcs(p){
 const blob=p.imageBlob?(p.imageBlob.startsWith('http')?p.imageBlob:BLOB_BASE+p.imageBlob):'';
 const list=[];
 list.push('photos/'+Math.floor(p.modelNo/1000)+'/'+p.modelNo+'.svg');
 if(p.imageUrl)list.push(thumb(p.imageUrl),p.imageUrl);
 if(blob)list.push(blob,thumb(blob));
 return [...new Set(list)];
}
window.__imgErr=function(img){
 const rest=(img.dataset.srcs||'').split('\n').filter(Boolean);
 if(rest.length){img.dataset.srcs=rest.slice(1).join('\n');img.src=rest[0];}
 else{const d=document.createElement('div');d.className='noimg';d.textContent='ფოტო არ არის';img.replaceWith(d);}
};
function filtered(){
 const q=$('q').value.trim().toLowerCase().replace(/^#/,'');
 const list=all.filter(p=>(cat==='all'||p.category===cat)&&(colour==='all'||p.colorGroup===colour)&&(brand==='all'||p.brand===brand)&&(gender==='all'||genderOf(p)===gender)&&(mark==='all'||(mark==='marked'&&(marked.has(p.modelNo)||p.marked))||(mark==='top'&&(p.autoScore||0)>=40))&&(!q||String(p.modelNo)===q||((p.brand||'')+' '+(p.name||'')+' '+(p.store||'')+' '+(p.color||'')).toLowerCase().includes(q)));
 const s=$('sort').value,heel=p=>p.heelCm==null?999:p.heelCm;
 const by={'new':(a,b)=>b.modelNo-a.modelNo,'no':(a,b)=>a.modelNo-b.modelNo,
 'heel-asc':(a,b)=>heel(a)-heel(b)||a.modelNo-b.modelNo,'heel-desc':(a,b)=>(b.heelCm??-1)-(a.heelCm??-1),
 'colour':(a,b)=>COLOURS.findIndex(c=>c[0]===a.colorGroup)-COLOURS.findIndex(c=>c[0]===b.colorGroup)||a.modelNo-b.modelNo,
 'price-asc':(a,b)=>(a.priceEur??1e9)-(b.priceEur??1e9),'price-desc':(a,b)=>(b.priceEur??-1)-(a.priceEur??-1),
 'discount':(a,b)=>(b.discountPct||0)-(a.discountPct||0),'score':(a,b)=>scoreOf(b)-scoreOf(a)||b.modelNo-a.modelNo,'brand':(a,b)=>(a.brand||'').localeCompare(b.brand||'')||b.modelNo-a.modelNo,'gender':(a,b)=>GENDERS.findIndex(g=>g[0]===genderOf(a))-GENDERS.findIndex(g=>g[0]===genderOf(b))||b.modelNo-a.modelNo}[s]||((a,b)=>b.modelNo-a.modelNo);
 return list.sort(by);
}
function card(p,i){
 const srcs=imgSrcs(p);
 const img=srcs.length?`<img src="${esc(srcs[0])}" data-srcs="${esc(srcs.slice(1).join('\n'))}" alt="${esc((p.brand||'')+' '+(p.name||''))}" loading="${i<6?'eager':'lazy'}" decoding="async" referrerpolicy="no-referrer" onerror="__imgErr(this)">`:'<div class="noimg">ფოტო არ არის</div>';
 const badge=p.totalScore!=null?`<span class="score">★ ${p.totalScore}/100</span>`:p.autoScore!=null?`<span class="score">★ ${p.autoScore}/50</span>`:'';
 const geo=p.rarity===0?'<span class="geo">საქართველოშია</span>':'';
 const star=`<button class="star${marked.has(p.modelNo)?' on':''}" data-no="${p.modelNo}" aria-label="მონიშვნა" title="მონიშვნა">${marked.has(p.modelNo)?'★':'☆'}</button>`;
 return `<article class="card"><div class="ph"><span class="no">#${p.modelNo}</span>${p.discountPct?`<span class="disc">-${p.discountPct}%</span>`:''}${badge}${geo}${star}${img}</div>
 <div class="pad"><div class="brand">${esc(p.brand)}</div><div class="name">${esc(p.name)}</div>
 <div class="meta">${esc(CATS[p.category]||p.category||'')} · ${esc(p.colorLabel||p.color||'')}${p.heelCm!=null?' · ქუსლი '+p.heelCm+' სმ':''}</div>
 ${p.sizes?`<div class="meta">ზომები: ${esc(p.sizes)}</div>`:''}
 <div class="price">${p.priceEur??''} €${p.oldPriceEur?`<span class="old">${p.oldPriceEur} €</span>`:''}</div>
 <a class="store" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.store)} ↗</a></div></article>`;
}
function render(){
 if(!all.length)return;
 const list=filtered();
 $('status').textContent=(brand==='all'?'':brand+' · ')+list.length+' მოდელი'+(loadedParts<PARTS?' · დანარჩენი იტვირთება…':'');
 $('grid').innerHTML=list.slice(0,shown).map(card).join('');
 $('more').hidden=shown>=list.length;
}
function chips(el,items,cur,set){
 el.innerHTML=items.map(([k,label,dot,count])=>`<button data-k="${esc(k)}" class="${k===cur?'active':''}">${dot?`<span class="dot" style="background:${dot}"></span>`:''}${esc(label)}${count!=null?' ('+count+')':''}</button>`).join('');
 el.querySelectorAll('button').forEach(b=>b.onclick=()=>{dirty=true;set(b.dataset.k);shown=PAGE;buildChips();render();window.scrollTo({top:0,behavior:'smooth'});});
}
function brandCounts(){
 const C=window.__COUNTS;
 if(C&&C.brands&&C.brands.length)return C.brands;
 const m=new Map();for(const p of all)if(p.brand)m.set(p.brand,(m.get(p.brand)||0)+1);
 return [...m].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
}
function buildBrands(){
 const brands=brandCounts(),sel=$('brand');
 if(sel){
  const alpha=[...brands].sort((a,b)=>a.name.localeCompare(b.name));
  sel.innerHTML='<option value="all">ბრენდი: ყველა ('+TOTAL+')</option>'+alpha.map(b=>`<option value="${esc(b.name)}">${esc(b.name)} (${b.count})</option>`).join('');
  sel.value=brand;
 }
 const top=brands.slice(0,14);
 chips($('brands'),[['all','ყველა ბრენდი',null,TOTAL],...top.map(b=>[b.name,b.name,null,b.count])],brand,v=>{brand=v;const s=$('brand');if(s)s.value=v;});
}
function buildChips(){
 const C=window.__COUNTS;chips($('cats'),Object.entries(CATS).map(([k,v])=>[k,v,null,k==='all'?TOTAL:(C?C.cat[k]||0:all.filter(p=>p.category===k).length)]),cat,v=>cat=v);
 chips($('colours'),COLOURS.map(([k,v,d])=>[k,v,d,k==='all'?TOTAL:(C?C.col[k]||0:all.filter(p=>p.colorGroup===k).length)]),colour,v=>colour=v);
 const gc=(C&&C.gender)||{};chips($('genders'),GENDERS.map(([k,v])=>[k,v,null,k==='all'?TOTAL:(gc[k]!=null?gc[k]:all.filter(p=>genderOf(p)===k).length)]),gender,v=>gender=v);
 if($('marks'))chips($('marks'),[['all','ყველა'],['marked','★ მონიშნული'],['top','ტოპი 40+',null,all.filter(p=>(p.autoScore||0)>=40).length||null]],mark,v=>mark=v);
 buildBrands();
}
function stats(){
 const done=loadedParts+failedParts>=PARTS;
 if(done)$('stats').textContent=all.length+' / '+TOTAL+' მოდელი · '+all.filter(p=>p.imageUrl||p.imageBlob).length+' ფოტოთი · ნომრები #1–#'+TOTAL;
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
 const seen=new Set(all.map(p=>p.modelNo));
 await Promise.all(Array.from({length:PARTS},(_,i)=>i+1).map(async i=>{
  try{const rows=await fetchPart(i);for(const r of rows)if(!seen.has(r.modelNo)){seen.add(r.modelNo);all.push(r);}loadedParts++;}
  catch(e){failedParts++;}
 }));
 stats();buildChips();if(dirty)render();
}
buildChips();paintStars();
$('grid').addEventListener('click',e=>{
 const b=e.target.closest('.star');if(!b)return;
 const no=+b.dataset.no;
 if(marked.has(no))marked.delete(no);else marked.add(no);
 saveMarked();paintStars();
 if(mark==='marked')render();
});
/* First 48 are already painted from inline HTML; fetch the rest only
   after first paint / idle so it never blocks the first screen. */
if('requestIdleCallback' in window)requestIdleCallback(()=>load(),{timeout:2000});
else setTimeout(load,800);
$('q').oninput=()=>{dirty=true;shown=PAGE;render();};
$('sort').onchange=()=>{dirty=true;shown=PAGE;render();};
if($('brand'))$('brand').onchange=e=>{dirty=true;brand=e.target.value;shown=PAGE;buildBrands();render();window.scrollTo({top:0,behavior:'smooth'});};
$('more').onclick=()=>{dirty=true;shown+=STEP;render();};
$('retry').onclick=()=>location.reload();
if('IntersectionObserver' in window){
 new IntersectionObserver(es=>{if(es[0].isIntersecting&&!$('more').hidden){shown+=STEP;render();}},{rootMargin:'600px'}).observe($('more'));
}
