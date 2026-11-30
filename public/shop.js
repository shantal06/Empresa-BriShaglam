const get = id => document.getElementById(id);
const money = cents => new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(cents / 100);
const node = (tag, value, className) => {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
};

let catalog = [];
let catalogState = 'loading';
const normalize = value => value.toLocaleLowerCase('es').normalize('NFD').replace(/\p{Diacritic}/gu, '');
let category = 'Todo';
let cart = {};
try {
  const previous = JSON.parse(localStorage.getItem('brisha-bolsa'));
  if (previous && typeof previous === 'object' && !Array.isArray(previous)) cart = previous;
} catch {}
const categories = ['Todo', 'Boxes', 'Maquillaje', 'Perfumes', 'Cuidado personal', 'Accesorios'];
const dialog = get('carrito');
const checkout = get('checkout');
const status = get('cart-status');
const searchInput = get('search');
const sortInput = get('sort');
const catalogStatus = get('catalog-status');
const clearFilters = get('clear-filters');
const retry = get('retry-catalog');
const filterButtons = categories.map(name => {
  const button = node('button', name);
  button.addEventListener('click', () => { category = name; renderCatalog(); });
  return button;
});
get('filters').append(...filterButtons);

function renderCatalog() {
  const search = normalize(searchInput.value.trim());
  filterButtons.forEach(button => button.setAttribute('aria-pressed', String(button.textContent === category)));
  const matches = catalog.filter(product => (category === 'Todo' || product.category === category) &&
    normalize([product.name, product.category, product.brand, product.model, product.description].join(' ')).includes(search));
  const sort = sortInput.value;
  if (sort === 'low') matches.sort((a, b) => a.price - b.price);
  if (sort === 'high') matches.sort((a, b) => b.price - a.price);
  clearFilters.hidden = catalogState !== 'ready' || (!search && category === 'Todo' && sort === 'recent');
  retry.hidden = catalogState !== 'error';
  if (catalogState !== 'ready') {
    catalogStatus.textContent = catalogState === 'loading' ? 'Cargando catálogo…' : 'No pudimos actualizar el catálogo.';
  } else if (matches.length) {
    catalogStatus.textContent = matches.length === 1 ? '1 producto' : matches.length + ' productos';
  } else {
    catalogStatus.textContent = catalog.length ? 'No encontramos productos con esos filtros.' : 'Pronto encontrarás aquí nuestros productos.';
  }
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
    copy.append(node('span', product.category, 'meta'), node('h3', product.name));
    const specification = [product.brand, product.model].filter(Boolean).join(' · ');
    if (specification) copy.append(node('p', specification, 'meta'));
    if (product.description) copy.append(node('p', product.description));
    copy.append(controls);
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
  if (!selected.length) {
    const browse = node('button', 'Ir al catálogo', 'quiet');
    browse.onclick = () => {
      dialog.close();
      get('catalogo').focus();
      get('catalogo').scrollIntoView();
    };
    get('cart-items').append(node('p', 'Tu bolsa está vacía.'), browse);
  }
}

async function loadCatalog() {
  catalogState = 'loading';
  renderCatalog();
  try {
    const response = await fetch('/api/products');
    if (!response.ok) throw new Error('No pudimos cargar el catálogo.');
    catalog = await response.json();
    const available = new Set(catalog.map(product => String(product.id)));
    for (const id of Object.keys(cart)) if (!available.has(id)) delete cart[id];
    catalogState = 'ready';
    renderCart();
  } catch {
    catalogState = 'error';
  }
  renderCatalog();
}
searchInput.addEventListener('input', renderCatalog);
sortInput.addEventListener('change', renderCatalog);
clearFilters.onclick = () => {
  category = 'Todo';
  searchInput.value = '';
  sortInput.value = 'recent';
  renderCatalog();
  searchInput.focus();
};
retry.onclick = loadCatalog;
for (const link of document.querySelectorAll('[data-category]')) {
  link.addEventListener('click', () => {
    category = link.dataset.category;
    searchInput.value = '';
    renderCatalog();
  });
}
get('open-cart').addEventListener('click', event => {
  event.preventDefault();
  if (!dialog.open) dialog.showModal();
});
async function loadCustomerProfile() {
  try {
    const response = await fetch('/api/customer/me', { cache: 'no-store' });
    return response.ok ? await response.json() : null;
  } catch { return null; }
}

const accountLink = get('shop-account');
let customerProfile;
async function refreshCustomerGreeting() {
  customerProfile = loadCustomerProfile();
  const profile = await customerProfile;
  const firstName = profile?.name?.trim().split(/\s+/, 1)[0];
  accountLink.textContent = firstName ? 'Hola, ' + firstName : 'Mi cuenta';
  if (firstName) accountLink.setAttribute('aria-label', 'Hola, ' + firstName + '. Abrir Mi cuenta');
  else accountLink.removeAttribute('aria-label');
}
refreshCustomerGreeting();
window.addEventListener('pageshow', event => {
  if (event.persisted) refreshCustomerGreeting();
});
dialog.addEventListener('toggle', async event => {
  if (event.newState !== 'open') return;
  const profile = await customerProfile;
  if (!profile || !dialog.open) return;
  if (!checkout.elements.name.value) checkout.elements.name.value = profile.name;
  if (profile.phone && !checkout.elements.contact.value) checkout.elements.contact.value = profile.phone;
});
const paymentSelect = checkout.elements.payment_method;
const paymentInstructions = get('payment-instructions');
const paymentMethods = fetch('/api/payment-methods').then(async response => {
  if (!response.ok) throw new Error('No pudimos cargar los métodos de pago.');
  const methods = await response.json();
  for (const [key, details] of Object.entries(methods)) {
    const option = node('option', details.label);
    option.value = key;
    paymentSelect.append(option);
  }
  if (Object.keys(methods).length) {
    paymentSelect.disabled = false;
    paymentSelect.required = true;
    get('payment-choice').hidden = false;
  }
  return methods;
}).catch(() => null);

function showPayment(details) {
  paymentInstructions.replaceChildren();
  paymentInstructions.hidden = !details;
  if (!details) return;
  paymentInstructions.append(node('h3', details.label));
  if (details.number) paymentInstructions.append(node('p', 'Número de Yape: ' + details.number));
  if (details.account) {
    paymentInstructions.append(node('p', 'Cuenta BCP en soles: ' + details.account), node('p', 'CCI: ' + details.cci));
  }
  if (details.qr) {
    const qr = node('img', '');
    qr.src = details.qr;
    qr.alt = 'QR de Yape';
    qr.width = 180;
    paymentInstructions.append(qr);
  }
  paymentInstructions.append(node('p', 'Conserva tu comprobante para la confirmación del pago.'));
}
paymentSelect.onchange = async () => showPayment((await paymentMethods)?.[paymentSelect.value]);

checkout.addEventListener('submit', async event => {
  event.preventDefault();
  const button = checkout.querySelector('button');
  button.disabled = true;
  status.textContent = '';
  try {
    const methods = await paymentMethods;
    if (!methods) throw new Error('No pudimos cargar los métodos de pago. Recarga la tienda.');
    if (!checkout.reportValidity()) return;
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
    showPayment(methods[input.payment_method]);
    renderCart();
    status.textContent = 'Pedido registrado. Tu código es ' + result.id + '.';
    await loadCatalog().catch(() => {});
  } catch (error) {
    status.textContent = error.message;
  } finally { button.disabled = false; }
});
renderCart();
loadCatalog();
