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
async function profile(code) {
  const user = await request('me');
  get('account-name').textContent = 'Hola, ' + user.name;
  get('account-email').textContent = user.email;
  get('recovery-code').value = code || '';
  get('recovery-card').hidden = !code;
  get('account-guest').hidden = true;
  get('account-profile').hidden = false;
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
    get('account-profile').hidden = true;
    get('account-guest').hidden = false;
    select('login');
  } catch (error) { status.textContent = error.message; }
};
select('login');
profile().catch(error => { if (error.status !== 401) status.textContent = error.message; });
