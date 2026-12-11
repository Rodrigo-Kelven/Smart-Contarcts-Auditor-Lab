// Front da loja ficticia. So textContent/atributos: nada de innerHTML com dados (a busca vulneravel
// reflete o termo no HTML do servidor; este arquivo nao agrava isso).
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const api = (path, body) => fetch(path, body ? { method: 'POST', body: JSON.stringify(body) } : undefined).then(async (r) => ({ ok: r.ok, data: await r.json() }));
let orderId = null;
let catalog = [];     // restaurantes (com pratos)
let activeCat = 'todos';

// ---- avisos e tema
function toast(msg) {
  const box = $('toasts'); if (!box) return;
  const t = el('div', { className: 'toast', textContent: msg }); box.append(t);
  setTimeout(() => t.remove(), 2600);
}
const saved = localStorage.getItem('theme'); if (saved) document.documentElement.dataset.theme = saved;
if ($('theme')) $('theme').onclick = () => {
  const dark = (document.documentElement.dataset.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
  document.documentElement.dataset.theme = dark ? 'light' : 'dark'; localStorage.setItem('theme', dark ? 'light' : 'dark');
};

// ---- carrinho
async function refreshCart() {
  if (!$('cart')) return;
  const { data } = await api('/api/cart');
  const items = data.items.map((i) => {
    const minus = el('button', { textContent: '−', ariaLabel: `menos ${i.name}` });
    const plus = el('button', { textContent: '+', ariaLabel: `mais ${i.name}` });
    minus.onclick = () => setQty(i.id, i.qty - 1); plus.onclick = () => setQty(i.id, i.qty + 1);
    return el('li', {}, el('img', { src: `/img/${i.id}.svg`, alt: '' }),
      el('div', {}, el('div', { textContent: i.name }), el('span', { className: 'qty' }, minus, el('b', { textContent: String(i.qty) }), plus)),
      el('div', { className: 'line-price', textContent: `${i.price * i.qty} LTA` }));
  });
  $('cart').replaceChildren(...(items.length ? items : [el('p', { className: 'cart-empty', textContent: 'Seu carrinho está vazio.' })]));
  $('cart-total').textContent = data.total;
}
async function add(dishId) {
  const { ok, data } = await api('/api/cart', { dishId, qty: 1 });
  toast(ok ? 'Adicionado ao carrinho 🛒' : `Erro: ${data.error}`); await refreshCart();
}
async function setQty(dishId, qty) { await api('/api/cart/set', { dishId, qty: Math.max(0, Math.min(20, qty)) }); await refreshCart(); }
document.addEventListener('click', (e) => { if (e.target.classList?.contains('add')) add(e.target.dataset.id); });

// ---- catalogo (so na pagina principal)
function dishCard(d) {
  const b = el('button', { className: 'add', textContent: 'Adicionar' }); b.dataset.id = d.id;
  return el('li', { className: 'dish' }, el('img', { src: `/img/${d.id}.svg`, alt: d.name, loading: 'lazy' }),
    el('div', { className: 'body' }, el('b', { textContent: d.name }), el('span', { className: 'desc', textContent: d.desc }), el('span', { className: 'price', textContent: `${d.price} LTA` })), b);
}
function renderMenu() {
  const q = ($('q')?.value ?? '').trim().toLowerCase();
  const sections = catalog
    .filter((r) => activeCat === 'todos' || r.category === activeCat)
    .map((r) => {
      const dishes = r.dishes.filter((d) => !q || `${d.name} ${d.desc} ${r.name}`.toLowerCase().includes(q));
      if (!dishes.length) return null;
      const sec = el('section', { className: 'restaurant' },
        el('div', { className: 'r-head' }, el('img', { src: `/img/${r.id}.svg`, alt: r.name }),
          el('div', {}, el('h3', { textContent: r.name }), el('div', { className: 'meta', textContent: `⭐ ${r.rating} · ${r.eta}` }), el('div', { className: 'meta', textContent: r.tagline }))),
        el('ul', { className: 'grid' }, ...dishes.map(dishCard)));
      sec.style.setProperty('--hue', r.hue); // via CSSOM: nao e bloqueado por CSP
      return sec;
    }).filter(Boolean);
  $('menu').replaceChildren(...(sections.length ? sections : [el('p', { className: 'empty', textContent: 'Nenhum prato encontrado.' })]));
}
async function renderOrders() {
  if (!$('orders')) return;
  const { data } = await api('/api/my-orders');
  $('orders').replaceChildren(...(data.length
    ? data.map((o) => el('li', {}, el('span', { textContent: `#${o.id} · ${o.total} LTA` }), el('span', { className: `tag ${o.status === 'pago' ? 'pago' : ''}`, textContent: o.status === 'pago' ? 'pago' : 'aguardando' })))
    : [el('li', { textContent: 'Nenhum pedido ainda.' })]));
}
function track() { // acompanhamento SIMULADO: so anima as etapas no navegador
  $('tracker').hidden = false; $('tracker-note').hidden = false;
  [...$('tracker').children].forEach((li, i) => { li.classList.remove('done'); setTimeout(() => li.classList.add('done'), 600 + i * 1800); });
}

if ($('menu')) {
  Promise.all([api('/api/restaurants'), api('/api/categories')]).then(([r, c]) => {
    catalog = r.data;
    $('categories').replaceChildren(...[{ id: 'todos', name: 'Todos', emoji: '✨' }, ...c.data].map((k) => {
      const b = el('button', { className: `chip${k.id === 'todos' ? ' active' : ''}`, type: 'button', textContent: `${k.emoji} ${k.name}` });
      b.onclick = () => { activeCat = k.id; [...$('categories').children].forEach((x) => x.classList.toggle('active', x === b)); renderMenu(); };
      return b;
    }));
    renderMenu();
  });
  $('q').addEventListener('input', renderMenu); // filtra enquanto digita; Enter/Buscar abre /search
  $('checkout').onclick = async () => {
    const { ok, data } = await api('/api/checkout', { payer: $('payer').value.trim() || undefined });
    $('payment').hidden = false;
    if (!ok) { $('status').className = 'err'; $('status').textContent = data.error; return; }
    orderId = data.orderId;
    $('order-id').textContent = data.orderId; $('amount').textContent = data.total;
    $('pay-to').textContent = data.payTo; $('token').textContent = data.token ?? '(modo mock)';
    $('status').className = ''; $('status').textContent = ''; $('tracker').hidden = true; $('tracker-note').hidden = true;
    toast(`Pedido #${data.orderId} criado`); refreshCart(); renderOrders();
  };
  $('pay').onclick = async () => {
    const { ok, data } = await api(`/api/orders/${orderId}/pay`, { txHash: $('txhash').value.trim() });
    $('status').className = ok ? 'ok' : 'err';
    $('status').textContent = ok ? 'Pedido pago' : `Falhou: ${data.error}`;
    if (ok) { toast('Pagamento confirmado 🎉'); track(); renderOrders(); }
  };
  renderOrders();
}
refreshCart();
