'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CATS={all:'ყველა',heels:'მაღალქუსლიანი',boots:'ჩექმა და ბოტილიონი',low:'დაბალი',sport:'სპორტული',open:'ღია',ballet:'ბალეტკა და მოკასინი',other:'სხვა'};
const COLOURS=[['all','ყველა ფერი','#fff'],['black','შავი','#111'],['white','თეთრი','#fff'],['beige','ბეჟი / ნიუდი','#d9c3a5'],['brown','ყავისფერი','#7b4a2b'],['grey','ნაცრისფერი','#888'],['red','წითელი','#c00'],['pink','ვარდისფერი','#f2a7bb'],['orange','ნარინჯისფერი','#e67e22'],['yellow','ყვითელი','#f1c40f'],['green','მწვანე','#2e7d32'],['blue','ლურჯი','#2456a6'],['purple','იისფერი','#7d3c98'],['metallic','მეტალიკი','#c0c0c0'],['multicolor','მრავალფერიანი','linear-gradient(90deg,red,orange,yellow,green,blue)'],['unknown','ფერი არ წერია','#ddd']];
let all=[],cat='all',colour='all',shown=120;
function filtered(){
 const q=$('q').value.trim().toLowerCase().replace(/^#/,'');
 let list=all.filter(p=>(cat==='all'||p.category===cat)&&(colour==='all'||p.colorGroup===colour)&&(!q||String(p.modelNo)===q||(p.brand+' '+p.name+' '+p.store+' '+p.color).toLowerCase().includes(q)));
 const s=$('sort').value,heel=p=>p.heelCm==null?999:p.heelCm;
 const by={'new':(a,b)=>b.modelNo-a.modelNo,'no':(a,b)=>a.modelNo-b.modelNo,
 'heel-asc':(a,b)=>heel(a)-heel(b)||a.modelNo-b.modelNo,'heel-desc':(a,b)=>(b.heelCm??-1)-(a.heelCm??-1),
 'colour':(a,b)=>COLOURS.findIndex(c=>c[0]===a.colorGroup)-COLOURS.findIndex(c=>c[0]===b.colorGroup)||a.modelNo-b.modelNo,
 'price-asc':(a,b)=>a.priceEur-b.priceEur,'price-desc':(a,b)=>b.priceEur-a.priceEur,
 'discount':(a,b)=>(b.discountPct||0)-(a.discountPct||0)}[s];
 return list.sort(by);
}
function render(){
 const list=filtered();
 $('status').textContent=list.length+' მოდელი';
 $('grid').innerHTML=list.slice(0,shown).map(p=>`<article class="card">
  <div class="ph"><span class="no">#${p.modelNo}</span>${p.discountPct?`<span class="disc">-${p.discountPct}%</span>`:''}
  ${(p.imageUrl||p.imageBlob)?`<img src="${esc(p.imageUrl||p.imageBlob)}" data-fb="${esc(p.imageBlob||'')}" alt="${esc(p.brand+' '+p.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="if(this.dataset.fb&&this.src!==this.dataset.fb){this.src=this.dataset.fb}else{this.remove()}">`:'<div class=meta>ფოტო იტვირთება</div>'}</div>
  <div class="pad"><div class="brand">${esc(p.brand)}</div><div class="name">${esc(p.name)}</div>
  <div class="meta">${esc(CATS[p.category]||p.category)} · ${esc(p.colorLabel||p.color||'')}${p.heelCm!=null?' · ქუსლი '+p.heelCm+' სმ':''}</div>
  ${p.sizes?`<div class="meta">ზომები: ${esc(p.sizes)}</div>`:''}
  <div class="price">${p.priceEur} €${p.oldPriceEur?`<span class="old">${p.oldPriceEur} €</span>`:''}</div>
  <a class="store" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.store)} ↗</a></div></article>`).join('');
 $('more').hidden=shown>=list.length;
}
function chips(el,items,cur,set){
 el.innerHTML=items.map(([k,label,dot,count])=>`<button data-k="${k}" class="${k===cur?'active':''}">${dot?`<span class="dot" style="background:${dot}"></span>`:''}${label}${count!=null?' ('+count+')':''}</button>`).join('');
 el.querySelectorAll('button').forEach(b=>b.onclick=()=>{set(b.dataset.k);shown=120;buildChips();render();});
}
function buildChips(){
 chips($('cats'),Object.entries(CATS).map(([k,v])=>[k,v,null,k==='all'?all.length:all.filter(p=>p.category===k).length]),cat,v=>cat=v);
 chips($('colours'),COLOURS.map(([k,v,d])=>[k,v,d,k==='all'?all.length:all.filter(p=>p.colorGroup===k).length]),colour,v=>colour=v);
}
$('q').oninput=()=>{shown=120;render();}; $('sort').onchange=render;
$('more').onclick=()=>{shown+=240;render();};
Promise.all([1,2,3,4].map(i=>fetch('shoes/shoes-part'+i+'.json').then(r=>r.json())))
 .then(parts=>{all=parts.flatMap(d=>Array.isArray(d)?d:d.products);
  $('stats').textContent=all.length+' მოდელი · '+all.filter(p=>p.imageUrl||p.imageBlob).length+' ფოტოთი · ნომრები #1–#'+Math.max(...all.map(p=>p.modelNo));
  buildChips();render();})
 .catch(()=>{$('status').textContent='კატალოგი ვერ ჩაიტვირთა.';});
