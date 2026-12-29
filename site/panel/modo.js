// Versión oscura o clara del panel: el botón de arriba a la derecha. Lo elegido se recuerda en este
// navegador; admin.html y api-docs.html lo leen antes de pintar.
const CLAVE = 'panel-modo';
const COLOR_BARRA = { oscuro: '#1c1d20', claro: '#f1f1f3' };

const modoActual = () => (document.documentElement.dataset.modo === 'claro' ? 'claro' : 'oscuro');

function aplicar(modo) {
  if (modo === 'claro') document.documentElement.dataset.modo = 'claro';
  else delete document.documentElement.dataset.modo;
  document.querySelector('meta[name="theme-color"]').content = COLOR_BARRA[modo];
  const boton = document.querySelector('[data-modo-boton]');
  const texto = `Cambiar a la versión ${modo === 'claro' ? 'oscura' : 'clara'}`;
  boton.title = texto;
  boton.setAttribute('aria-label', texto);
}

export function iniciarModo() {
  aplicar(modoActual());
  document.querySelector('[data-modo-boton]').addEventListener('click', () => {
    const modo = modoActual() === 'claro' ? 'oscuro' : 'claro';
    aplicar(modo);
    // Guardarlo avisa también al Swagger (iframe) y a otras pestañas abiertas, con el evento «storage».
    try { localStorage.setItem(CLAVE, modo); } catch { /* sin almacenamiento, vale hasta recargar */ }
  });
  window.addEventListener('storage', (e) => { if (e.key === CLAVE) aplicar(e.newValue === 'claro' ? 'claro' : 'oscuro'); });
}
