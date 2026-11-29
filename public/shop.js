const get = id => document.getElementById(id);
const money = cents => new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(cents / 100);
const node = (tag, value, className) => {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
};

let catalog = [];
let category = 'Todo';
let cart = {};
try {
  const previous = JSON.parse(localStorage.getItem('brisha-bolsa'));
  if (previous && typeof previous === 'object' && !Array.isArray(previous)) cart = previous;
} catch {}
const categories = ['Todo', 'Boxes', 'Maquillaje', 'Cuidado personal', 'Accesorios'];
const dialog = get('carrito');
const checkout = get('checkout');
const status = get('cart-status');
const filterButtons = categories.map(name => {
  const button = node('button', name);
  button.addEventListener('click', () => { category = name; renderCatalog(); });
  return button;
});
get('filters').append(...filterButtons);

function renderCatalog() {
  const search = get('search').value.trim().toLocaleLowerCase('es');
  filterButtons.forEach(button => button.setAttribute('aria-pressed', String(button.textContent === category)));
  const matches = catalog.filter(product => (category === 'Todo' || product.category === category) &&
    [product.name, product.category, product.description].join(' ').toLocaleLowerCase('es').includes(search));
  get('catalog-status').textContent = matches.length ? '' : catalog.length ? 'No encontramos productos con esos filtros.' : 'Pronto encontrarás aquí nuestros productos.';
  get('products').replaceChildren(...matches.map(product => {
    const card = node('article', '', 'card');
    const placeholder = node('div', '◇', 'product-placeholder');
    placeholder.setAttribute('aria-hidden', 'true');
    if (product.image) {
      const image = node('img', '');
      image.src = product.image;
      image.alt = product.name;
      image.loading = 'lazy';
      image.addEventListener('error', () => image.replaceWith(placeholder));
      card.append(image);
    } else card.append(placeholder);
    const copy = node('div', '', 'card-copy');
    const controls = node('div', '', 'fields');
    const button = node('button', product.stock ? 'Agregar' : 'Agotado', 'button');
    button.disabled = !product.stock;
    button.addEventListener('click', () => {
      change(product, 1);
      if (!dialog.open) dialog.showModal();
    });
    controls.append(node('strong', money(product.price)), button);
    copy.append(node('span', product.category, 'meta'), node('h3', product.name), node('p', product.description), controls);
    card.append(copy);
    return card;
  }));
}

function change(product, amount) {
  const next = (cart[product.id] || 0) + amount;
  if (next > Math.min(product.stock, 99)) {
    status.textContent = 'Alcanzaste la cantidad disponible.';
    return;
  }
  if (next <= 0) delete cart[product.id];
  else cart[product.id] = next;
  status.textContent = '';
  renderCart();
}

function renderCart() {
  const selected = catalog.filter(product => Number.isInteger(cart[product.id]) && cart[product.id] > 0);
  try { localStorage.setItem('brisha-bolsa', JSON.stringify(cart)); } catch {}
  get('cart-count').textContent = selected.reduce((sum, product) => sum + cart[product.id], 0);
  get('total').textContent = money(selected.reduce((sum, product) => sum + product.price * cart[product.id], 0));
  checkout.hidden = !selected.length;
  get('cart-items').replaceChildren(...selected.map(product => {
    const amount = cart[product.id];
    const row = node('div', '', 'row');
    const controls = node('div', '', 'fields');
    const minus = node('button', '−', 'quiet');
    const plus = node('button', '+', 'quiet');
    minus.setAttribute('aria-label', 'Quitar una unidad de ' + product.name);
    plus.setAttribute('aria-label', 'Agregar una unidad de ' + product.name);
    minus.onclick = () => change(product, -1);
    plus.onclick = () => change(product, 1);
    controls.append(minus, node('span', amount), plus);
    row.append(node('span', product.name), controls, node('strong', money(product.price * amount)));
    return row;
  }));
  if (!selected.length) get('cart-items').append(node('p', 'Tu bolsa está vacía.'));
}

async function loadCatalog() {
  const response = await fetch('/api/products');
  if (!response.ok) throw new Error('No pudimos cargar el catálogo.');
  catalog = await response.json();
  renderCatalog();
  renderCart();
}
get('search').addEventListener('input', renderCatalog);
get('open-cart').addEventListener('click', event => { event.preventDefault(); dialog.showModal(); });
checkout.addEventListener('submit', async event => {
  event.preventDefault();
  const button = checkout.querySelector('button');
  button.disabled = true;
  status.textContent = '';
  try {
    const input = Object.fromEntries(new FormData(checkout));
    const items = catalog.filter(product => cart[product.id]).map(product => ({ id: product.id, quantity: cart[product.id] }));
    const response = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, items }) });
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 409) await loadCatalog().catch(() => {});
      throw new Error(result.error);
    }
    cart = {};
    checkout.reset();
    renderCart();
    status.textContent = 'Pedido registrado. Tu código es ' + result.id + '.';
    await loadCatalog().catch(() => {});
  } catch (error) {
    status.textContent = error.message;
  } finally { button.disabled = false; }
});
loadCatalog().catch(error => { get('catalog-status').textContent = error.message; });
