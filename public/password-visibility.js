for (const [index, input] of [...document.querySelectorAll('input[type="password"]')].entries()) {
  const label = input.closest('label');
  const field = document.createElement('div');
  field.className = 'password-field';
  label.before(field);
  field.append(label);
  input.id ||= 'password-field-' + index;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quiet password-visibility';
  button.setAttribute('aria-controls', input.id);
  field.append(button);

  function setVisible(visible) {
    input.type = visible ? 'text' : 'password';
    button.textContent = visible ? 'Ocultar' : 'Mostrar';
    button.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
  }

  setVisible(false);
  button.addEventListener('click', () => setVisible(input.type === 'password'));
  input.form.addEventListener('reset', () => setVisible(false));
}
