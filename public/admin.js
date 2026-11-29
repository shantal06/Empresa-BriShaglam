const get = id => document.getElementById(id);
const login = get('login');
const form = get('product');
const status = get('status');
let editing = null;
const money = cents => new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(cents / 100);

function node(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}
async function request(path, method = 'GET', data) {
  const options = { method };
  if (data) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(data);
  }
  const response = await fetch('/api/' + path, options);
  const payload = await response.json();
  if (!response.ok) throw Object.assign(new Error(payload.error), { status: response.status });
  return payload;
}
function showPanel(active) {
  login.hidden = active;
  get('admin').hidden = !active;
  get('logout').hidden = !active;
  if (!active) {
    get('orders').replaceChildren();
    get('inventory').replaceChildren();
    clearProduct();
  }
}
function clearProduct() {
  form.reset();
  editing = null;
  get('product-title').textContent = 'Nuevo producto';
  get('reset').hidden = true;
}
async function load() {
  const [orders, products] = await Promise.all([request('admin/orders'), request('products')]);
  showPanel(true);
  get('inventory').replaceChildren(...products.map(product => {
    const row = node('div', '', 'row');
    const title = node('div', '');
    title.append(node('strong', product.name), node('p', money(product.price) + ' · Stock ' + product.stock, 'meta'));
    const button = node('button', 'Editar', 'quiet');
    button.onclick = () => {
      editing = product.id;
      get('product-title').textContent = 'Editar producto';
      get('reset').hidden = false;
      for (const key of ['name', 'description', 'category', 'stock', 'image']) form.elements[key].value = product[key];
      form.elements.price.value = (product.price / 100).toFixed(2);
      form.elements.name.focus();
    };
    row.append(title, button);
    return row;
  }));
  if (!products.length) get('inventory').append(node('p', 'Aún no hay productos.'));
  get('orders').replaceChildren(...orders.map(order => {
    const row = node('article', '', 'row');
    const copy = node('div', '');
    const items = node('ul', '', 'order-lines');
    items.append(...order.items.map(item => node('li', item.quantity + ' × ' + item.name)));
    copy.append(node('strong', order.id + ' · ' + money(order.total)), node('p', order.name + ' · ' + order.contact), items);
    const label = node('label', 'Estado del pedido', 'order-state');
    const select = node('select', '');
    select.append(...['Recibido', 'En preparación', 'Enviado', 'Entregado'].map(value => node('option', value)));
    select.value = order.status;
    select.onchange = async () => {
      select.disabled = true;
      try {
        await request('admin/orders/' + order.id, 'PATCH', { status: select.value });
        order.status = select.value;
        status.textContent = 'Estado actualizado.';
      } catch (error) {
        select.value = order.status;
        status.textContent = error.message;
      } finally { select.disabled = false; }
    };
    label.append(select);
    row.append(copy, label);
    return row;
  }));
  if (!orders.length) get('orders').append(node('p', 'Aún no hay pedidos.'));
}
get('reset').onclick = clearProduct;
get('logout').onclick = async () => {
  try { await request('admin/logout', 'POST'); showPanel(false); status.textContent = ''; }
  catch (error) { status.textContent = error.message; }
};
login.onsubmit = async event => {
  event.preventDefault();
  try {
    await request('admin/login', 'POST', Object.fromEntries(new FormData(login)));
    login.reset();
    await load();
    status.textContent = '';
  } catch (error) { status.textContent = error.message; }
};
form.onsubmit = async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(form));
    data.price = Math.round(Number(data.price) * 100);
    data.stock = Number(data.stock);
    await request(editing ? 'admin/products/' + editing : 'admin/products', editing ? 'PUT' : 'POST', data);
    clearProduct();
    await load();
    status.textContent = 'Producto guardado.';
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
};
load().catch(error => {
  showPanel(false);
  if (error.status !== 401) status.textContent = error.message;
});
