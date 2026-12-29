// El .env de clientes, guardado en el servidor para que salga cargado al iniciar sesión, en cualquier
// dispositivo y a todo el equipo del panel. Se guarda solo al cargar un archivo; el servidor lo cifra antes de meterlo en la base
// (/api/credenciales) y lo devuelve con la sesión abierta. «Olvidar» lo quita de aquí y de allí.
import { alLeerArchivoEnv, cargarEnv, envCargado, olvidarEnv } from './credenciales.js';
import { api } from './util.js';

const ESPERA = 6000; // si el servidor tarda más, el panel se pinta y el .env entra cuando llegue

let aviso;
let temporizador;
function avisar(texto, error = false) {
  aviso ||= document.body.appendChild(Object.assign(document.createElement('p'), { className: 'aviso-env' }));
  aviso.setAttribute('role', error ? 'alert' : 'status');
  aviso.classList.toggle('aviso-env--error', error);
  aviso.textContent = texto;
  aviso.hidden = false;
  clearTimeout(temporizador);
  temporizador = setTimeout(() => { aviso.hidden = true; }, error ? 12000 : 6000);
}

// Los guardados y borrados van en orden: gana siempre lo último que se hizo.
let cola = Promise.resolve();
const enCola = (hacer) => { cola = cola.then(hacer, hacer); return cola; };

function guardar({ texto }) {
  return enCola(async () => {
    try {
      await api('/api/credenciales', { method: 'PUT', body: { texto } });
      avisar('.env guardado: saldrá cargado al iniciar sesión a todo el equipo.');
    } catch (error) {
      avisar(`El .env funciona en esta pestaña, pero no se ha guardado: ${error.message}`, true);
    }
  });
}

export async function olvidarEnvGuardado() {
  if (!confirm('¿Olvidar el .env? Se borra también el guardado, para todo el equipo: habrá que volver a cargar el archivo.')) return;
  olvidarEnv();
  await enCola(async () => {
    try { await api('/api/credenciales', { method: 'DELETE' }); } catch (error) {
      avisar(`No se ha borrado el .env guardado: ${error.message}`, true);
    }
  });
}

async function traer() {
  try {
    const { texto } = await api('/api/credenciales');
    // Si mientras tanto se ha cargado un archivo, manda el archivo.
    if (texto && !envCargado()) cargarEnv(texto, '.env guardado');
  } catch (error) {
    avisar(`No se ha podido cargar el .env guardado: ${error.message}`, true);
  }
}

// Al arrancar el panel. Se resuelve cuando ya está cargado (o no hay, o tarda demasiado).
export function iniciarEnvGuardado() {
  alLeerArchivoEnv(guardar);
  return Promise.race([traer(), new Promise((r) => { setTimeout(r, ESPERA); })]);
}
