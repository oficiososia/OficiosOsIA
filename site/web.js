// Web comercial de OficiosOsIA: menú del móvil, animaciones y formulario de contacto.
// El formulario no tiene servidor: abre el correo del visitante con el mensaje ya escrito
// para oficiososia@gmail.com. Si más adelante se quiere recibir sin correo (Resend, Notion…),
// basta con cambiar enviar().
const CORREO = 'oficiososia@gmail.com';

const menuBtn = document.querySelector('.menu-btn');
const nav = document.getElementById('nav');
const cabecera = document.querySelector('.top');
const reducido = matchMedia('(prefers-reduced-motion: reduce)').matches;

function abrirMenu(abrir) {
  nav.classList.toggle('is-open', abrir);
  document.body.classList.toggle('menu-abierto', abrir);
  menuBtn.setAttribute('aria-expanded', String(abrir));
  menuBtn.setAttribute('aria-label', abrir ? 'Cerrar menú' : 'Abrir menú');
}
menuBtn.addEventListener('click', () => abrirMenu(!nav.classList.contains('is-open')));
nav.addEventListener('click', (e) => { if (e.target.closest('a')) abrirMenu(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') abrirMenu(false); });

// Cabecera: sombra al bajar y barra de progreso de lectura.
const progreso = document.querySelector('.progress');
function alDesplazar() {
  const max = document.documentElement.scrollHeight - innerHeight;
  progreso.style.setProperty('--p', max > 0 ? (scrollY / max).toFixed(4) : 0);
  cabecera.classList.toggle('is-scrolled', scrollY > 8);
}
addEventListener('scroll', alDesplazar, { passive: true });
alDesplazar();
document.documentElement.style.setProperty('--top-h', cabecera.offsetHeight + 'px');

// Aparecer al hacer scroll, con un pequeño escalonado entre hermanos.
const grupos = ['.head', '.grid > .cell', '.steps > .step', '.price__col', '.faq details', '.contact__copy', '.form', '.foot__grid > div'];
const aparecer = new IntersectionObserver((entradas) => {
  for (const e of entradas) if (e.isIntersecting) { e.target.classList.add('is-in'); aparecer.unobserve(e.target); }
}, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
for (const sel of grupos) {
  document.querySelectorAll(sel).forEach((el) => {
    if (el.closest('.hero') || el.parentElement.classList.contains('stack')) return;
    // En el móvil las tarjetas deslizables aparecen en bloque: la que está fuera de pantalla no debe quedarse oculta.
    if (el.parentElement.classList.contains('swipe') && matchMedia('(max-width: 640px)').matches) {
      if (!el.parentElement.classList.contains('reveal')) { el.parentElement.classList.add('reveal'); aparecer.observe(el.parentElement); }
      return;
    }
    el.classList.add('reveal');
    el.style.setProperty('--i', [...el.parentElement.children].indexOf(el) % 6);
    aparecer.observe(el);
  });
}

// El chat del hero se va escribiendo, con «escribiendo…» entre mensaje y mensaje.
const chat = document.querySelector('.chat');
if (chat) {
  const msgs = [...chat.querySelectorAll('.msg')];
  const pie = chat.querySelector('.chat__foot');
  const escribiendo = document.createElement('div');
  escribiendo.className = 'typing';
  escribiendo.innerHTML = '<i></i><i></i><i></i>';
  pie.before(escribiendo);
  if (reducido) { msgs.forEach((m) => m.classList.add('is-in')); pie.classList.add('is-in'); }
  else {
    let t = 900;
    msgs.forEach((m) => {
      const sale = m.classList.contains('msg--out');
      setTimeout(() => { m.before(escribiendo); escribiendo.classList.toggle('out', sale); escribiendo.classList.add('is-on'); }, t);
      t += sale ? 1100 : 700;
      setTimeout(() => { escribiendo.classList.remove('is-on'); m.classList.add('is-in'); }, t);
      t += 350;
    });
    setTimeout(() => pie.classList.add('is-in'), t + 200);
  }
}

// Móvil: botón fijo de reunión cuando ya has pasado el hero y no estás en contacto.
const cta = document.querySelector('.cta-movil');
const hero = document.querySelector('.hero');
const contacto = document.getElementById('contacto');
let heroVisible = true, contactoVisible = false;
new IntersectionObserver(([e]) => { heroVisible = e.isIntersecting; cta.classList.toggle('is-on', !heroVisible && !contactoVisible); }).observe(hero);
new IntersectionObserver(([e]) => { contactoVisible = e.isIntersecting; cta.classList.toggle('is-on', !heroVisible && !contactoVisible); }).observe(contacto);

// «Cómo trabajamos»: cada tarjeta se queda pegada y la de debajo la tapa; la tapada se encoge un poco.
const pila = document.querySelector('.steps.stack');
if (pila) {
  const cartas = [...pila.children];
  cartas.forEach((c, i) => c.style.setProperty('--i', i));
  const apilar = () => {
    cartas.forEach((c, i) => {
      const sig = cartas[i + 1];
      if (!sig || reducido) return;
      const a = c.getBoundingClientRect(), b = sig.getBoundingClientRect();
      const p = Math.min(Math.max((a.bottom - b.top) / a.height, 0), 1);
      c.style.setProperty('--s', (1 - p * 0.06).toFixed(4));
      c.style.setProperty('--b', (1 - p * 0.25).toFixed(3));
    });
  };
  addEventListener('scroll', apilar, { passive: true });
  addEventListener('resize', apilar);
  apilar();
}

// Móvil: puntos bajo las tarjetas deslizables.
document.querySelectorAll('.swipe').forEach((lista) => {
  const puntos = document.createElement('div');
  puntos.className = 'swipe-dots';
  puntos.setAttribute('aria-hidden', 'true');
  puntos.innerHTML = [...lista.children].map(() => '<i></i>').join('');
  lista.after(puntos);
  const marcar = () => {
    const paso = lista.children[0].getBoundingClientRect().width + 12;
    const i = Math.min(lista.children.length - 1, Math.round(lista.scrollLeft / paso));
    [...puntos.children].forEach((p, j) => p.classList.toggle('is-on', j === i));
  };
  lista.addEventListener('scroll', marcar, { passive: true });
  marcar();
});

document.getElementById('anio').textContent = new Date().getFullYear();

const form = document.getElementById('form-contacto');
const aviso = form.querySelector('.form__msg');
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(form));
  const falta = [];
  if (!d.nombre?.trim()) falta.push('tu nombre');
  if (!d.contacto?.trim()) falta.push('un teléfono o correo');
  if (!d.mensaje?.trim()) falta.push('qué te gustaría mejorar');
  if (!d.privacidad) falta.push('aceptar la política de privacidad');
  if (falta.length) {
    aviso.classList.add('is-error');
    aviso.textContent = 'Falta ' + falta.join(', ') + '.';
    return;
  }
  enviar(d);
});

function enviar(d) {
  const asunto = `Primera reunión · ${d.empresa?.trim() || d.nombre.trim()}`;
  const cuerpo = [
    `Nombre: ${d.nombre.trim()}`,
    `Empresa: ${d.empresa?.trim() || '-'}`,
    `Contacto: ${d.contacto.trim()}`,
    '',
    d.mensaje.trim(),
  ].join('\n');
  window.location.href = `mailto:${CORREO}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;
  aviso.classList.remove('is-error');
  aviso.textContent = `Se ha abierto tu correo con el mensaje listo. Si no se abre, escríbenos a ${CORREO}.`;
}
