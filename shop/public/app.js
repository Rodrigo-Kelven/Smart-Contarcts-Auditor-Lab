// Front simples (so textContent: nada de innerHTML com dados).
const $ = (id) => document.getElementById(id);
const api = (path, body) => fetch(path, body ? { method: 'POST', body: JSON.stringify(body) } : undefined).then(async (r) => ({ ok: r.ok, data: await r.json() }));
let orderId = null;

async function refreshCart() {
  if (!$('cart')) return;
  const { data } = await api('/api/cart');
  $('cart').replaceChildren(...data.items.map((i) => Object.assign(document.createElement('li'), { textContent: `${i.qty} x ${i.name} (${i.price} LTA)` })));
  $('cart-total').textContent = data.total;
}
async function add(dishId) { await api('/api/cart', { dishId, qty: 1 }); await refreshCart(); }

document.addEventListener('click', (e) => { if (e.target.classList?.contains('add')) add(e.target.dataset.id); });

if ($('menu')) {
  api('/api/restaurants').then(({ data }) => {
    for (const r of data) {
      const h = Object.assign(document.createElement('h3'), { textContent: r.name });
      const ul = document.createElement('ul');
      for (const d of r.dishes) {
        const li = Object.assign(document.createElement('li'), { textContent: `${d.name} - ${d.price} LTA ` });
        li.append(Object.assign(document.createElement('button'), { className: 'add', textContent: 'Adicionar' }));
        li.lastChild.dataset.id = d.id;
        ul.append(li);
      }
      $('menu').append(h, ul);
    }
  });
  $('checkout').onclick = async () => {
    const { ok, data } = await api('/api/checkout', { payer: $('payer').value.trim() || undefined });
    if (!ok) { $('status').textContent = data.error; $('payment').hidden = false; return; }
    orderId = data.orderId;
    $('order-id').textContent = data.orderId; $('amount').textContent = data.total;
    $('pay-to').textContent = data.payTo; $('token').textContent = data.token ?? '(modo mock)';
    $('payment').hidden = false; $('status').textContent = ''; refreshCart();
  };
  $('pay').onclick = async () => {
    const { ok, data } = await api(`/api/orders/${orderId}/pay`, { txHash: $('txhash').value.trim() });
    $('status').textContent = ok ? 'Pedido pago' : `Falhou: ${data.error}`;
  };
}
refreshCart();
