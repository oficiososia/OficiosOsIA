// Web comercial de OficiosOsIA: menú del móvil y formulario de contacto.
// El formulario no tiene servidor: abre el correo del visitante con el mensaje ya escrito
// para oficiososia@gmail.com. Si más adelante se quiere recibir sin correo (Resend, Notion…),
// basta con cambiar enviar().
const CORREO = 'oficiososia@gmail.com';

const menuBtn = document.querySelector('.menu-btn');
const nav = document.getElementById('nav');
menuBtn.addEventListener('click', () => {
  const abierto = nav.classList.toggle('is-open');
  menuBtn.setAttribute('aria-expanded', String(abierto));
  menuBtn.textContent = abierto ? 'Cerrar' : 'Menú';
});
nav.addEventListener('click', (e) => {
  if (e.target.closest('a') && nav.classList.contains('is-open')) menuBtn.click();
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
