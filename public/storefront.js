async function applyStorefrontSettings() {
  const response = await fetch('/api/storefront');
  if (!response.ok) return;
  const settings = await response.json();
  const main = document.getElementById('storefront-content');
  const sections = new Map([...main.children].map(section => [section.dataset.storeSection, section]));
  if (settings.order.some((key, index) => main.children[index]?.dataset.storeSection !== key)) {
    for (const key of settings.order) main.append(sections.get(key));
  }
  document.getElementById('store-title').textContent = settings.title;
  document.getElementById('store-accent').textContent = settings.accent;
  const description = document.getElementById('store-description');
  description.textContent = settings.description;
  description.hidden = !settings.description;

  const hero = sections.get('hero');
  hero.classList.toggle('store-media-left', settings.layout === 'left');
  const container = document.getElementById('store-media');
  if (settings.image) {
    const image = document.createElement('img');
    image.alt = 'Portada de Brisha Glam';
    image.addEventListener('load', () => {
      if (container.querySelector('video:not([hidden])')) return;
      container.prepend(image);
      container.querySelector('.store-original-art')?.remove();
    }, { once: true });
    image.src = settings.image;
  }
  if (settings.video) {
    const video = document.createElement('video');
    video.hidden = true;
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.setAttribute('aria-label', 'Video de portada de Brisha Glam');
    if (settings.image) video.poster = settings.image;
    video.addEventListener('loadedmetadata', () => {
      video.hidden = false;
      for (const element of [...container.children]) if (element !== video) element.remove();
    }, { once: true });
    container.append(video);
    video.src = settings.video;
  }
}
applyStorefrontSettings().catch(() => {});
