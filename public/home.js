const toggle=document.getElementById('menuToggle'),nav=document.getElementById('mainNav');
    toggle.addEventListener('click',()=>{const open=nav.classList.toggle('open');toggle.setAttribute('aria-expanded',String(open));toggle.textContent=open?'×':'☰';});
    nav.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>{nav.classList.remove('open');toggle.setAttribute('aria-expanded','false');toggle.textContent='☰';}));
    document.getElementById('year').textContent=new Date().getFullYear();
    const reveal=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('visible');reveal.unobserve(e.target);}}),{threshold:.12});
    document.querySelectorAll('.service-card,.gallery-tile,.promo-card,.about-copy,.contact-panel').forEach(el=>{el.classList.add('reveal');reveal.observe(el);});
