const get = id => document.getElementById(id);
const login = get('login');
const form = get('product');
const status = get('status');
const staffForm = get('staff-form');
const staffPasswordDialog = get('staff-password-dialog');
const staffPasswordForm = get('staff-password-form');
const staffPasswordStatus = get('staff-password-status');
let staffPasswordUsername;
const roleNames = { boss: 'Jefe', admin: 'Administrador', seller: 'Vendedor', delivery: 'Delivery' };
const navigation = [...document.querySelectorAll('[data-section]')];
const orderStates = ['Recibido', 'En preparación', 'Listo para envío', 'Enviado', 'Entregado'];
let activeSection;
function selectSection(section) {
  activeSection = section;
  if (section === 'storefront') loadStorefront();
  if (section === 'customers') {
    loadCustomers().catch(error => { status.textContent = error.message; });
  }
  if (section === 'staff') loadStaff().catch(error => { status.textContent = error.message; });
  if (section === 'investments') loadInvestments().catch(error => { status.textContent = error.message; });
  if (section === 'sales') {
    loadSales().catch(error => { status.textContent = error.message; });
  }
  if (section === 'summary' && !get('dashboard-power-bi').hidden) {
    loadPowerBi();
    loadDashboardSales().catch(error => { status.textContent = error.message; });
  }
  for (const button of navigation) {
    const selected = button.dataset.section === section;
    get(button.dataset.section + '-panel').hidden = !selected;
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}
for (const button of navigation) button.onclick = () => selectSection(button.dataset.section);

const storefrontForm = get('storefront-form');
const storefrontStatus = get('storefront-status');
const storefrontSave = get('storefront-save');
const storefrontNames = { hero: 'Portada', collections: 'Categorías', catalog: 'Catálogo', shipping: 'Envíos' };
let storefrontOrder = [];

function renderStorefrontOrder() {
  get('storefront-order').replaceChildren(...storefrontOrder.map((section, index) => {
    const row = node('li', '', 'row');
    row.append(node('span', storefrontNames[section]));
    const controls = node('div', '', 'fields');
    for (const [step, label] of [[-1, 'Subir'], [1, 'Bajar']]) {
      const button = node('button', label, 'quiet');
      button.type = 'button';
      button.setAttribute('aria-label', label + ' ' + storefrontNames[section]);
      const next = index + step;
      button.disabled = next < 0 || next >= storefrontOrder.length;
      button.onclick = () => {
        [storefrontOrder[index], storefrontOrder[next]] = [storefrontOrder[next], storefrontOrder[index]];
        renderStorefrontOrder();
        const buttons = get('storefront-order').children[next].querySelectorAll('button');
        const same = buttons[step === -1 ? 0 : 1];
        (same.disabled ? buttons[step === -1 ? 1 : 0] : same).focus();
      };
      controls.append(button);
    }
    row.append(controls);
    return row;
  }));
}

async function loadStorefront() {
  storefrontSave.disabled = true;
  storefrontStatus.textContent = 'Cargando portada…';
  try {
    const settings = await request('storefront');
    for (const key of ['title', 'accent', 'description', 'image', 'video', 'layout', 'promoTitle', 'promoImage', 'promoVideo', 'whatsapp']) {
      storefrontForm.elements[key].value = settings[key];
    }
    storefrontForm.elements.promoEnabled.checked = settings.promoEnabled;
    storefrontOrder = settings.order;
    renderStorefrontOrder();
    storefrontStatus.textContent = '';
    storefrontSave.disabled = false;
  } catch (error) { storefrontStatus.textContent = error.message; }
}

storefrontForm.onsubmit = async event => {
  event.preventDefault();
  storefrontSave.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(storefrontForm));
    await request('admin/storefront', 'PUT', { ...data, order: storefrontOrder, promoEnabled: storefrontForm.elements.promoEnabled.checked });
    storefrontStatus.textContent = 'Cambios guardados. Recarga la tienda para verlos.';
  } catch (error) { storefrontStatus.textContent = error.message; }
  finally { storefrontSave.disabled = false; }
};

function renderSummary(orders, products) {
  get('total-orders').textContent = orders.length;
  get('dashboard-pending').textContent = orders.filter(order => order.status !== 'Entregado').length;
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
  get('staff-recovery').hidden = active;
  get('admin').hidden = !active;
  get('logout').hidden = !active;
  if (!active) {
    activeSection = undefined;
    sales = [];
    investments = [];
    get('investment-history').replaceChildren();
    clearInvestment();
    get('dashboard-power-bi').hidden = true;
    clearPowerBi();
    salesForm.reset();
    renderSales();
    get('orders').replaceChildren();
    get('staff-list').replaceChildren();
    get('customer-list').replaceChildren();
    staffForm.reset();
    get('inventory').replaceChildren();
    clearProduct();
  }
}
const salesForm = get('sales-form');
const salesPeriod = get('sales-period');
const channels = ['TikTok', 'WhatsApp', 'Instagram', 'Web'];
let sales = [];
let investments = [];
let editingInvestment;

function limaToday() {
  return new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
}

const investmentForm = get('investment-form');
function clearInvestment() {
  editingInvestment = undefined;
  investmentForm.reset();
  investmentForm.elements.date.max = limaToday();
  investmentForm.elements.date.value = limaToday();
  get('investment-title').textContent = 'Registrar inversión';
  get('investment-cancel').hidden = true;
}
get('investment-cancel').onclick = clearInvestment;

async function loadInvestments() {
  const records = await request('admin/investments');
  const history = get('investment-history');
  investmentForm.elements.date.max = limaToday();
  if (!investmentForm.elements.date.value) investmentForm.elements.date.value = limaToday();
  history.replaceChildren(...records.map(record => {
    const row = node('article', '', 'row');
    const details = node('div', '');
    details.append(node('strong', record.description), node('p', record.spent_on + ' · ' + record.category + ' · ' + money(record.total)));
    const edit = node('button', 'Editar', 'quiet');
    edit.onclick = () => {
      editingInvestment = record.id;
      get('investment-title').textContent = 'Editar inversión';
      get('investment-cancel').hidden = false;
      investmentForm.elements.description.value = record.description;
      investmentForm.elements.category.value = record.category;
      investmentForm.elements.total.value = (record.total / 100).toFixed(2);
      investmentForm.elements.date.value = record.spent_on;
      investmentForm.elements.description.focus();
    };
    row.append(details, edit);
    return row;
  }));
  if (!records.length) history.append(node('p', 'Aún no hay inversiones registradas.'));
}

investmentForm.onsubmit = async event => {
  event.preventDefault();
  const button = investmentForm.querySelector('.button');
  button.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(investmentForm));
    await request(editingInvestment ? 'admin/investments/' + editingInvestment : 'admin/investments',
      editingInvestment ? 'PUT' : 'POST', { ...data, total: Math.round(Number(data.total) * 100) });
    clearInvestment();
    await loadInvestments();
    status.textContent = 'Inversión guardada.';
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
};

function renderSales() {
  const days = Number(salesPeriod.value);
  const since = days ? new Date(Date.parse(limaToday()) - (days - 1) * 86400000).toISOString().slice(0, 10) : '';
  const rows = sales.filter(sale => sale.sold_on >= since);
  const byCategory = new Map();
  let invested = 0;
  for (const entry of investments) {
    if (entry.spent_on < since) continue;
    invested += entry.total;
    byCategory.set(entry.category, (byCategory.get(entry.category) || 0) + entry.total);
  }
  get('report-investment').textContent = money(invested);
  get('report-balance').textContent = money(rows.reduce((sum, row) => sum + row.total, 0) - invested);
  const categories = get('report-investment-by-category');
  categories.replaceChildren(...[...byCategory].sort((a, b) => b[1] - a[1]).map(([name, amount]) =>
    node('p', name + ' · ' + money(amount))));

  const totals = channels.map(channel => {
    const entries = rows.filter(sale => sale.channel === channel);
    return { channel, count: entries.length, total: entries.reduce((sum, sale) => sum + sale.total, 0) };
  });
  const maximum = Math.max(...totals.map(channel => channel.total));
  const leaders = maximum ? totals.filter(channel => channel.total === maximum).map(channel => channel.channel) : [];
  get('sales-leading').textContent = leaders.join(' · ') || 'Sin ventas';
  get('sales-count').textContent = rows.length;
  get('sales-total').textContent = money(totals.reduce((sum, channel) => sum + channel.total, 0));
  get('sales-chart').replaceChildren(...totals.map(({ channel, count, total }) => {
    const label = node('label', channel + ' · ' + money(total) + ' · ' + count + (count === 1 ? ' venta' : ' ventas'), 'dashboard-bar');
    const bar = document.createElement('progress');
    bar.max = maximum || 1;
    bar.value = total;
    label.append(bar);
    return label;
  }));
  const history = get('sales-history');
  history.replaceChildren(...rows.map(sale => {
    const row = node('div', '', 'row');
    row.append(node('span', sale.sold_on), node('span', sale.channel), node('strong', money(sale.total)));
    return row;
  }));
  if (!rows.length) history.append(node('p', 'Aún no hay ventas en este periodo.'));
}

const powerBiReport = get('power-bi-report');
const powerBiStatus = get('power-bi-status');
const powerBiOpen = get('power-bi-open');
const powerBiForm = get('power-bi-form');
let powerBiRequest = 0;

function clearPowerBi() {
  powerBiRequest++;
  powerBiReport.replaceChildren();
  powerBiOpen.hidden = true;
  powerBiOpen.removeAttribute('href');
  powerBiStatus.textContent = '';
  powerBiForm.reset();
  get('power-bi-settings').open = false;
}

async function loadPowerBi() {
  if (!powerBiOpen.hidden) return;
  const requestId = ++powerBiRequest;
  powerBiStatus.textContent = 'Cargando configuración de Power BI…';
  try {
    const { url } = await request('admin/power-bi');
    if (requestId !== powerBiRequest) return;
    if (!url) {
      powerBiStatus.textContent = 'Abre Configurar informe para conectar tu informe de Power BI.';
      return;
    }
    powerBiForm.elements.url.value = url;
    powerBiOpen.href = url;
    powerBiOpen.hidden = false;
    if (window.location.protocol !== 'https:') {
      powerBiStatus.textContent = 'Usa Abrir Power BI para verlo desde esta dirección local. La vista dentro del panel requiere HTTPS.';
      return;
    }
    const frame = document.createElement('iframe');
    frame.title = 'Informe de ventas de Brisha Glam en Power BI';
    frame.src = url;
    frame.loading = 'lazy';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    powerBiReport.replaceChildren(frame);
    powerBiStatus.textContent = 'Inicia sesión en Microsoft si Power BI lo solicita.';
  } catch (error) {
    if (requestId === powerBiRequest) powerBiStatus.textContent = error.message;
  }
}

powerBiForm.onsubmit = async event => {
  event.preventDefault();
  const button = powerBiForm.querySelector('button');
  button.disabled = true;
  try {
    await request('admin/power-bi', 'PUT', Object.fromEntries(new FormData(powerBiForm)));
    clearPowerBi();
    status.textContent = 'Informe de Power BI guardado.';
    await loadPowerBi();
  } catch (error) { powerBiStatus.textContent = error.message; }
  finally { button.disabled = false; }
};

async function loadDashboardSales() {
  const rows = await request('admin/sales');
  if (get('dashboard-power-bi').hidden || activeSection !== 'summary') return;

  const today = limaToday();
  const month = rows.filter(row => row.sold_on.startsWith(today.slice(0, 7)));
  const daily = month.filter(row => row.sold_on === today);
  const total = month.reduce((sum, row) => sum + row.total, 0);
  const channels = new Map();
  for (const row of month) channels.set(row.channel, (channels.get(row.channel) || 0) + row.total);
  const highest = Math.max(0, ...channels.values());
  const leaders = [...channels].filter(([, amount]) => amount === highest).map(([channel]) => channel);
  get('dashboard-sales-day').textContent = money(daily.reduce((sum, row) => sum + row.total, 0));
  get('dashboard-sales-month').textContent = money(total);
  get('dashboard-ticket').textContent = money(month.length ? total / month.length : 0);
  get('dashboard-channel').textContent = leaders.join(' · ') || 'Sin ventas';
}

get('dashboard-refresh').onclick = async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    status.textContent = '';
    await load();
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
};

async function loadSales() {
  [sales, investments] = await Promise.all([request('admin/sales'), request('admin/investments')]);
  salesForm.elements.date.max = limaToday();
  if (!salesForm.elements.date.value) salesForm.elements.date.value = limaToday();
  renderSales();
}
salesPeriod.onchange = renderSales;
salesForm.onsubmit = async event => {
  event.preventDefault();
  const button = salesForm.querySelector('button');
  button.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(salesForm));
    await request('admin/sales', 'POST', { ...data, total: Math.round(Number(data.total) * 100) });
    salesForm.reset();
    status.textContent = 'Venta registrada.';
    await loadSales();
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
};

function clearProduct() {
  form.reset();
  editing = null;
  get('product-title').textContent = 'Nuevo producto';
  get('cancel-product-edit').hidden = true;
}
async function loadCustomers() {
  const customers = await request('admin/customers');
  const list = get('customer-list');
  list.replaceChildren(...customers.map(customer => {
    const row = node('div', '', 'row');
    row.append(node('strong', customer.name), node('span', customer.email), node('span', customer.phone || 'Celular pendiente'));
    return row;
  }));
  if (!customers.length) list.append(node('p', 'Aún no hay clientes registrados.'));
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
    const changePassword = node('button', 'Cambiar contraseña', 'quiet');
    changePassword.onclick = () => {
      staffPasswordUsername = account.username;
      get('staff-password-account').textContent = account.name + ' · ' + account.username;
      staffPasswordStatus.textContent = '';
      staffPasswordForm.reset();
      staffPasswordDialog.showModal();
    };
    const actions = node('div', '', 'account-options');
    actions.append(changePassword, button);
    row.append(actions);
    return row;
  }));
  if (!accounts.length) get('staff-list').append(node('p', 'Aún no hay cuentas de personal.'));
}

async function load() {
  const user = await request('admin/me');
  const canManageInventory = ['boss', 'admin'].includes(user.role);
  get('staff-session').textContent = user.name + ' · ' + roleNames[user.role];
  for (const button of navigation) {
    const section = button.dataset.section;
    button.hidden = ['staff', 'sales', 'customers', 'investments'].includes(section) ? user.role !== 'boss' : section !== 'orders' && !canManageInventory;
  }
  if (!navigation.some(button => !button.hidden && button.dataset.section === activeSection)) {
    activeSection = canManageInventory ? 'summary' : 'orders';
  }
  get('dashboard-power-bi').hidden = user.role !== 'boss';
  get('dashboard-sales-metrics').hidden = user.role !== 'boss';
  showPanel(true);
  selectSection(activeSection);
  const [orders, products] = await Promise.all([request('admin/orders'), canManageInventory ? request('admin/products') : []]);
  if (canManageInventory) renderSummary(orders, products);
  get('inventory').replaceChildren(...products.map(product => {
    const row = node('div', '', 'row');
    const title = node('div', '');
    title.append(node('strong', product.name), node('p', [product.brand, product.model, money(product.price), 'Stock ' + product.stock, product.published ? 'Publicado' : 'Oculto'].filter(Boolean).join(' · '), 'meta'));
    const button = node('button', 'Editar', 'quiet');
    button.onclick = () => {
      editing = product.id;
      get('product-title').textContent = 'Editar producto';
      get('cancel-product-edit').hidden = false;
      for (const key of ['name', 'description', 'category', 'stock', 'image', 'brand', 'model']) form.elements[key].value = product[key];
      form.elements.price.value = (product.price / 100).toFixed(2);
      form.elements.name.focus();
    };
    const visibility = node('button', product.published ? 'Quitar del catálogo' : 'Volver a publicar', 'quiet');
    visibility.onclick = async () => {
      visibility.disabled = true;
      try {
        await request('admin/products/' + product.id, 'PATCH', { published: !product.published });
        await load();
        status.textContent = product.published ? 'Producto retirado del catálogo.' : 'Producto publicado.';
      } catch (error) { status.textContent = error.message; }
      finally { visibility.disabled = false; }
    };
    const actions = node('div', '', 'account-options');
    actions.append(button, visibility);
    row.append(title, actions);
    return row;
  }));
  if (!products.length) get('inventory').append(node('p', 'Aún no hay productos.'));
  get('orders').replaceChildren(...orders.map(order => {
    const row = node('article', '', 'row');
    const copy = node('div', '');
    const items = node('ul', '', 'order-lines');
    items.append(...order.items.map(item => node('li', item.quantity + ' × ' + item.name)));
    copy.append(node('strong', order.id + ' · ' + money(order.total)), node('p', order.name + ' · ' + order.contact), items);
    if (order.payment_method) {
      const paymentLabel = order.payment_method === 'yape' ? 'Yape' : 'Transferencia BCP';
      const paymentState = node('p', paymentLabel + ' · ' + (order.payment_confirmed ? 'Pago confirmado' : order.receipt_revision ? 'Comprobante en revisión' : 'Pago pendiente'));
      copy.append(paymentState);
      if (canManageInventory) {
        if (order.receipt_revision) {
          const proof = node('a', 'Ver comprobante ↗', 'quiet');
          proof.href = '/api/admin/orders/' + order.id + '/receipt';
          proof.target = '_blank';
          proof.rel = 'noopener';
          copy.append(proof);
        }
        const paymentButton = node('button', order.payment_confirmed ? 'Marcar pago pendiente' : 'Confirmar pago', 'quiet');
        paymentButton.onclick = async () => {
          paymentButton.disabled = true;
          try {
            await request('admin/orders/' + order.id + '/payment', 'PATCH', { confirmed: !order.payment_confirmed, receiptRevision: order.receipt_revision });
            await load();
            status.textContent = 'Estado del pago actualizado.';
          } catch (error) { status.textContent = error.message; }
          finally { paymentButton.disabled = false; }
        };
        copy.append(paymentButton);
      }
    }
    const label = node('label', 'Estado del pedido', 'order-state');
    const select = node('select', '');
    const nextDeliveryState = { 'Listo para envío': 'Enviado', Enviado: 'Entregado' }[order.status];
    const allowed = user.role === 'delivery'
      ? [order.status, nextDeliveryState].filter(Boolean)
      : orderStates;
    select.append(...allowed.map(value => node('option', value)));
    select.disabled = allowed.length < 2;
    select.value = order.status;
    select.onchange = async () => {
      select.disabled = true;
      try {
        await request('admin/orders/' + order.id, 'PATCH', { status: select.value });
        order.status = select.value;
        if (canManageInventory) renderSummary(orders, products);
        if (user.role === 'delivery') await load();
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
staffPasswordDialog.addEventListener('close', () => staffPasswordForm.reset());
staffPasswordForm.onsubmit = async event => {
  event.preventDefault();
  const button = staffPasswordForm.querySelector('button[type="submit"], .button');
  button.disabled = true;
  staffPasswordStatus.textContent = '';
  try {
    const data = Object.fromEntries(new FormData(staffPasswordForm));
    await request('admin/staff/' + encodeURIComponent(staffPasswordUsername), 'PUT', data);
    staffPasswordDialog.close();
    status.textContent = 'Contraseña actualizada.';
  } catch (error) { staffPasswordStatus.textContent = error.message; }
  finally { button.disabled = false; }
};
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
get('cancel-product-edit').onclick = clearProduct;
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
  if (get('admin').hidden) showPanel(false);
  if (error.status !== 401) status.textContent = error.message;
});
