const get = id => document.getElementById(id);
const status = get('account-status');
const views = [...document.querySelectorAll('[data-account-view]')];
async function request(action, method = 'GET', data) {
  const response = await fetch('/api/customer/' + action, {
    method,
    headers: data ? { 'Content-Type': 'application/json' } : undefined,
    body: data ? JSON.stringify(data) : undefined
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}
function select(view) {
  for (const button of views) {
    const selected = button.dataset.accountView === view;
    get(button.dataset.accountView).hidden = !selected;
    button.setAttribute('aria-pressed', String(selected));
  }
  status.textContent = '';
}
function receiptForm(order) {
  const form = document.createElement('form');
  const label = document.createElement('label');
  label.textContent = 'Captura de pago (JPG o PNG, hasta 5 MB)';
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = 'image/jpeg,image/png';
  file.required = true;
  label.append(file);
  const button = document.createElement('button');
  button.className = 'quiet';
  button.textContent = order.receipt_uploaded ? 'Reemplazar comprobante' : 'Subir comprobante';
  const feedback = document.createElement('p');
  feedback.setAttribute('role', 'status');
  form.append(label, button, feedback);
  form.onsubmit = async event => {
    event.preventDefault();
    const image = file.files[0];
    if (!image || image.size > 5 * 1024 * 1024) {
      feedback.textContent = 'Selecciona una imagen de hasta 5 MB.';
      return;
    }
    button.disabled = true;
    try {
      const response = await fetch('/api/customer/orders/' + order.id + '/receipt', {
        method: 'PUT', headers: { 'Content-Type': image.type }, body: image
      });
      if (!response.ok) throw new Error((await response.json()).error);
      await loadOrders();
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
  return form;
}

async function loadOrders() {
  const list = get('order-history');
  try {
    const orders = await request('orders');
    list.replaceChildren(...orders.map(order => {
      const row = document.createElement('article');
      const summary = document.createElement('p');
      row.append(summary);
      const date = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', dateStyle: 'medium' })
        .format(new Date(order.created.replace(' ', 'T') + 'Z'));
      summary.textContent = order.id + ' · ' + date + ' · ' + order.status;
      if (order.payment_method) {
        summary.textContent += ' · ' + (order.payment_method === 'yape' ? 'Yape' : 'Transferencia BCP') +
          ' · ' + (order.payment_confirmed ? 'Pago confirmado' : order.receipt_uploaded ? 'Comprobante en revisión' : 'Pago pendiente');
        if (!order.payment_confirmed) row.append(receiptForm(order));
      }
      return row;
    }));
    if (!orders.length) list.textContent = 'Los pedidos que hagas con tu sesión iniciada aparecerán aquí.';
  } catch (error) {
    list.textContent = error.message;
  }
}
get('refresh-orders').onclick = loadOrders;
async function profile(code) {
  const user = await request('me');
  get('account-name').textContent = 'Hola, ' + user.name;
  get('account-email').textContent = user.email;
  get('account-phone').textContent = user.phone || '';
  get('account-phone').hidden = !user.phone;
  get('account-add-phone').hidden = Boolean(user.phone);
  if (code) {
    get('recovery-code').value = code;
    get('recovery-card').hidden = false;
  }
  get('account-guest').hidden = true;
  get('account-profile').hidden = false;
  await loadOrders();
  status.textContent = '';
}
for (const button of views) {
  const view = button.dataset.accountView;
  button.onclick = () => select(view);
  const form = get(view);
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector('button');
    submit.disabled = true;
    try {
      const result = await request(view, 'POST', Object.fromEntries(new FormData(form)));
      await profile(result.recoveryCode);
      form.reset();
    } catch (error) { status.textContent = error.message; }
    finally { submit.disabled = false; }
  };
}
get('account-add-phone').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    await request('me', 'PATCH', Object.fromEntries(new FormData(form)));
    await profile();
    form.reset();
    status.textContent = 'Celular guardado.';
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
};
get('copy-code').onclick = async () => {
  try {
    await navigator.clipboard.writeText(get('recovery-code').value);
    status.textContent = 'Código copiado.';
  } catch {
    get('recovery-code').select();
    status.textContent = 'Copia el código seleccionado.';
  }
};
get('account-logout').onclick = async () => {
  try {
    await request('logout', 'POST');
    get('recovery-code').value = '';
    get('recovery-card').hidden = true;
    get('account-profile').hidden = true;
    get('order-history').replaceChildren();
    get('account-guest').hidden = false;
    select('login');
  } catch (error) { status.textContent = error.message; }
};
select('login');
profile().catch(error => { if (error.status !== 401) status.textContent = error.message; });
