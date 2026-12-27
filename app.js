'use strict';
const grid = document.getElementById('grid');
const filtersEl = document.getElementById('filters');
const statusEl = document.getElementById('status');
const modal = document.getElementById('modal');
let products = [];
let current = null;

const fmt = n => n.toLocaleString('ka-GE') + ' ₾';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function render(cat) {
  const list = cat === 'ყველა' ? products : products.filter(p => p.category === cat);
  statusEl.textContent = list.length + ' ნივთი';
  grid.innerHTML = list.map(p => `
    <button class="card" data-slug="${esc(p.slug)}">
      <img src="${esc(p.image)}" alt="${esc(p.titleKa)}" loading="lazy">
      <div class="pad">
        <p class="cat">${esc(p.category)}</p>
        <h3>${esc(p.titleKa)}</h3>
        <p class="price">${fmt(p.priceGel)}</p>
      </div>
    </button>`).join('');
  grid.querySelectorAll('.card').forEach(c => c.addEventListener('click', () => openProduct(c.dataset.slug)));
}

function openProduct(slug) {
  current = products.find(p => p.slug === slug);
  if (!current) return;
  document.getElementById('modal-img').src = current.image;
  document.getElementById('modal-img').alt = current.titleKa;
  document.getElementById('modal-cat').textContent = current.category;
  document.getElementById('modal-title').textContent = current.titleKa;
  document.getElementById('modal-price').textContent = fmt(current.priceGel);
  document.getElementById('modal-desc').textContent = current.descriptionKa || '';
  const rows = [];
  if (current.weight) rows.push(['წონა', current.weight]);
  if (current.dimensionsCm) rows.push(['ზომები', current.dimensionsCm]);
  if (current.size) rows.push(['ზომა', current.size]);
  (current.details || []).forEach(d => { if (d.value) rows.push([d.label, d.value]); });
  document.getElementById('modal-details').innerHTML =
    rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  document.getElementById('order-msg').textContent = '';
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeModal() { modal.hidden = true; document.body.style.overflow = ''; }
modal.querySelectorAll('[data-close]').forEach(el => el.addEventListener('click', closeModal));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

document.getElementById('order-form').addEventListener('submit', e => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const order = {
    product: current ? current.titleKa : '',
    priceGel: current ? current.priceGel : null,
    name: fd.get('name'), phone: fd.get('phone'),
    at: new Date().toISOString()
  };
  const saved = JSON.parse(localStorage.getItem('samkauli-orders') || '[]');
  saved.push(order);
  localStorage.setItem('samkauli-orders', JSON.stringify(saved));
  document.getElementById('order-msg').textContent =
    'მოთხოვნა ჩაიწერა ამ მოწყობილობაზე. შეკვეთას ნათია დაადასტურებს პირადად — გთხოვთ, ასევე მიწეროთ მას პირდაპირ.';
  e.target.reset();
});

fetch('products.json')
  .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(data => {
    products = data.products;
    const cats = ['ყველა', ...data.categories.map(c => c.name)];
    filtersEl.innerHTML = cats.map((c, i) =>
      `<button class="${i === 0 ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
    filtersEl.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      filtersEl.querySelectorAll('button').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      render(b.dataset.cat);
    }));
    render('ყველა');
  })
  .catch(() => { statusEl.textContent = 'პროდუქტები ვერ ჩაიტვირთა. გახსენით გვერდი ვებ-სერვერიდან (მაგ. GitHub Pages).'; });
