const toggle = document.getElementById('assistant-toggle');
const panel = document.getElementById('assistant');
const log = document.getElementById('assistant-log');
const form = document.getElementById('assistant-form');
const options = document.getElementById('assistant-options');
const search = document.getElementById('search');

const guides = [
  { label: 'Mi cuenta', terms: /cuenta|registr|contrasena|sesion/, answer: 'Puedes crear tu cuenta, iniciar sesión o recuperar tu contraseña desde Mi cuenta.', action: 'Abrir Mi cuenta', href: '/cuenta' },
  { label: 'Ver catálogo', terms: /catalogo|producto|precio|buscar|comprar/, answer: 'En el catálogo puedes buscar por nombre y filtrar por categoría.', action: 'Ir al catálogo', category: 'Todo' },
  { label: 'Explorar boxes', terms: /\bbox\b|boxes|caja|regalo/, answer: 'En la categoría Boxes puedes ver los combos disponibles y sus precios.', action: 'Ver boxes', category: 'Boxes' },
  { label: 'Hacer un pedido', terms: /pedido|pagar|pago|yape/, answer: 'Agrega productos a tu bolsa, ingresa tu nombre y celular y registra el pedido. Brisha Glam coordinará contigo el pago y la entrega.', action: 'Abrir mi bolsa', cart: true },
  { label: 'Abrir mi bolsa', terms: /carrito|bolsa|subtotal/, answer: 'En Mi bolsa puedes revisar tus productos, ajustar cantidades y ver el subtotal.', action: 'Abrir mi bolsa', cart: true },
  { label: 'Consultar envíos', terms: /envio|delivery|provincia|entrega|recojo/, answer: 'Hacemos envíos a nivel nacional en Perú. Después de registrar tu pedido, coordinaremos contigo la entrega.', action: 'Ver información de envíos', target: 'envios' },
  { label: 'Ver maquillaje', terms: /maquillaje|labial|rubor|base/, answer: 'La categoría Maquillaje reúne los productos disponibles para tu rutina.', action: 'Ir a Maquillaje', category: 'Maquillaje' },
  { label: 'Ver perfumes', terms: /perfume|fragancia|colonia/, answer: 'En Perfumes puedes consultar las fragancias publicadas, sus marcas y modelos.', action: 'Ir a Perfumes', category: 'Perfumes' },
  { label: 'Cuidado personal', terms: /cuidado|mascarilla/, answer: 'Aquí puedes ver los productos disponibles de cuidado personal.', action: 'Ver cuidado personal', category: 'Cuidado personal' },
  { label: 'Ver accesorios', terms: /accesorio|esponja|brocha/, answer: 'Consulta los accesorios disponibles y sus precios.', action: 'Ir a Accesorios', category: 'Accesorios' }
];

function setOpen(open, restoreFocus = true) {
  panel.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  if (open) document.getElementById('assistant-close').focus();
  else if (restoreFocus) toggle.focus();
}

function message(text, className) {
  const line = document.createElement('p');
  line.textContent = text;
  if (className) line.className = className;
  log.append(line);
}

function answer(question, guide) {
  message(question, 'assistant-question');
  if (!guide) {
    message('Puedes preguntarme por el catálogo, los boxes, los pedidos o los envíos. También puedes usar los botones de abajo.');
  } else {
    message(guide.answer);
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'quiet assistant-action';
    action.textContent = guide.action;
    action.onclick = () => {
      setOpen(false, false);
      if (guide.href) { window.location.assign(guide.href); return; }
      if (guide.cart) {
        document.getElementById('open-cart').click();
        return;
      }
      if (guide.category) {
        search.value = '';
        search.dispatchEvent(new Event('input'));
        const filter = [...document.querySelectorAll('#filters button')].find(button => button.textContent === guide.category);
        filter?.click();
        if (filter) filter.focus({ preventScroll: true });
        document.getElementById('catalogo').scrollIntoView();
        return;
      }
      const target = document.getElementById(guide.target);
      target.focus({ preventScroll: true });
      target.scrollIntoView();
    };
    log.append(action);
  }
  log.scrollTop = log.scrollHeight;
}

for (const guide of guides) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quiet';
  button.textContent = guide.label;
  button.onclick = () => answer(guide.label, guide);
  options.append(button);
}

toggle.onclick = () => setOpen(panel.hidden);
document.getElementById('assistant-close').onclick = () => setOpen(false);
panel.addEventListener('keydown', event => {
  if (event.key === 'Escape') setOpen(false);
});
form.onsubmit = event => {
  event.preventDefault();
  const question = form.elements.question.value.trim();
  if (!question) return;
  const normalized = question.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
  answer(question, guides.find(guide => guide.terms.test(normalized)));
  form.reset();
};
