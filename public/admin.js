const get = id => document.getElementById(id);
const login = get('login');
const form = get('product');
const status = get('status');
const staffForm = get('staff-form');
const roleNames = { boss: 'Jefe', admin: 'Administrador', seller: 'Vendedor' };
const navigation = [...document.querySelectorAll('[data-section]')];
const orderStates = ['Recibido', 'En preparación', 'Enviado', 'Entregado'];
let activeSection;
function selectSection(section) {
  activeSection = section;
  for (const button of navigation) {
    const selected = button.dataset.section === section;
    get(button.dataset.section + '-panel').hidden = !selected;
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}
for (const button of navigation) button.onclick = () => selectSection(button.dataset.section);

function renderSummary(orders, products) {
  get('total-orders').textContent = orders.length;
  get('total-products').textContent = products.length;
  get('total-stock').textContent = products.reduce((sum, product) => sum + product.stock, 0);
  const chart = get('order-chart');
  chart.replaceChildren();
  if (!orders.length) {
    chart.append(node('p', 'Los pedidos aparecerán aquí cuando se registren.'));
    return;
  }
  for (const state of orderStates) {
    const count = orders.filter(order => order.status === state).length;
    const label = node('label', state + ' · ' + count, 'dashboard-bar');
    const meter = document.createElement('progress');
    meter.max = orders.length;
    meter.value = count;
    label.append(meter);
    chart.append(label);
  }
}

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
    activeSection = undefined;
    get('orders').replaceChildren();
    get('staff-list').replaceChildren();
    staffForm.reset();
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
async function loadStaff() {
  const accounts = await request('admin/staff');
  get('staff-list').replaceChildren(...accounts.map(account => {
    const row = node('div', '', 'row');
    row.append(node('div', account.name + ' · ' + account.username + ' · ' + roleNames[account.role] + (account.active ? ' · Activo' : ' · Inactivo')));
    const button = node('button', account.active ? 'Desactivar' : 'Activar', 'quiet');
    button.onclick = async () => {
      button.disabled = true;
      try {
        await request('admin/staff/' + encodeURIComponent(account.username), 'PATCH', { active: !account.active });
        await loadStaff();
        status.textContent = 'Cuenta actualizada.';
      } catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    };
    row.append(button);
    return row;
  }));
  if (!accounts.length) get('staff-list').append(node('p', 'Aún no hay cuentas de personal.'));
}

async function load() {
  const user = await request('admin/me');
  const canManageInventory = user.role !== 'seller';
  const [orders, products] = await Promise.all([request('admin/orders'), canManageInventory ? request('products') : []]);
  get('staff-session').textContent = user.name + ' · ' + roleNames[user.role];
  for (const button of navigation) {
    const section = button.dataset.section;
    button.hidden = section === 'staff' ? user.role !== 'boss' : section !== 'orders' && !canManageInventory;
  }
  if (!navigation.some(button => !button.hidden && button.dataset.section === activeSection)) {
    activeSection = canManageInventory ? 'summary' : 'orders';
  }
  selectSection(activeSection);
  if (canManageInventory) renderSummary(orders, products);
  if (user.role === 'boss') await loadStaff();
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
    select.append(...orderStates.map(value => node('option', value)));
    select.value = order.status;
    select.onchange = async () => {
      select.disabled = true;
      try {
        await request('admin/orders/' + order.id, 'PATCH', { status: select.value });
        order.status = select.value;
        if (canManageInventory) renderSummary(orders, products);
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
staffForm.onsubmit = async event => {
  event.preventDefault();
  const button = staffForm.querySelector('button');
  button.disabled = true;
  try {
    await request('admin/staff', 'POST', Object.fromEntries(new FormData(staffForm)));
    staffForm.reset();
    await loadStaff();
    status.textContent = 'Cuenta creada.';
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
};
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
