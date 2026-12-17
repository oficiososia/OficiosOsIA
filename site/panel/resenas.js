// Clientes › Reseñas: las reseñas de Google de un cliente y su contestador con IA, como en su antiguo
// Super Admin › Reseñas Google. Nada se publica en Google sin pulsar «Aprobar y publicar» (salvo que se
// encienda «Responder solas» en el contestador). `montarResenas(cuerpo, pedir)` pinta la sección dentro
// de `cuerpo`; `pedir(accion, extra)` hace POST /api/clientes con las credenciales del cliente.
import { escapar } from './util.js';

const FILTROS = [['por_responder', 'Por responder'], ['aprobadas', 'Aprobadas'], ['respondidas', 'Respondidas'], ['todas', 'Todas']];
const ETIQUETA = { pendiente: 'Sin respuesta', propuesta: 'Propuesta lista', aprobada: 'Aprobada · falta publicar', publicada: 'Respondida', error: 'Error al publicar' };
const CLASE = { pendiente: 'pendiente', propuesta: 'en-curso', aprobada: 'en-curso', publicada: 'hecha', error: 'dudas' };
const AVISOS_GOOGLE = {
  conectado: 'Cuenta de Google conectada. Las respuestas aprobadas se publicarán directamente en Google.',
  error: 'No se pudo conectar con Google. Mira el aviso en «Google Business Profile».',
  cancelado: 'Conexión con Google cancelada.',
};

export function enFiltro(r, filtro) {
  const e = r.estadoRespuesta;
  if (filtro === 'todas') return true;
  if (filtro === 'por_responder') return e === 'pendiente' || e === 'propuesta' || e === 'error';
  if (filtro === 'aprobadas') return e === 'aprobada';
  return e === 'publicada';
}

const estrellas = (n) => {
  const v = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
  return `<span class="resena__estrellas" aria-label="${v} de 5 estrellas">${'★'.repeat(v)}<span>${'★'.repeat(5 - v)}</span></span>`;
};
const fecha = (iso, conHora = false) => (iso
  ? new Date(iso).toLocaleString('es-ES', conHora ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' })
  : '—');
// Enlace (sin escapar) para abrir la reseña en Google, o las reseñas de la ficha si no hay directo.
export const urlGoogle = (r, placeId) => (typeof r.google_maps_uri === 'string' && /^https:\/\//.test(r.google_maps_uri) ? r.google_maps_uri
  : placeId && /^[A-Za-z0-9_-]{10,}$/.test(placeId) ? `https://search.google.com/local/reviews?placeid=${encodeURIComponent(placeId)}` : null);

// El aviso de vuelta de Google (?google=conectado|error|cancelado) se enseña una vez y se quita de la URL.
function avisoVueltaGoogle() {
  const p = new URLSearchParams(location.search);
  const g = p.get('google');
  if (!g) return '';
  p.delete('google');
  history.replaceState(null, '', `${location.pathname}${p.toString() ? `?${p}` : ''}${location.hash}`);
  return AVISOS_GOOGLE[g] || '';
}

export function montarResenas(cuerpo, pedir) {
  let datos = null;
  let filtro = null;
  let fichas = null;
  let aviso = avisoVueltaGoogle();
  const raiz = document.createElement('div');
  raiz.className = 'resenas';
  cuerpo.replaceChildren(raiz);

  const googleListo = () => Boolean(datos?.contestador?.google?.conectada && datos?.contestador?.google?.ubicacion);

  function htmlCabecera() {
    const c = datos.config;
    const rating = Number(c?.rating_promedio || 0);
    const porResponder = datos.resenas.filter((r) => enFiltro(r, 'por_responder')).length;
    return `<div class="resenas__cabeza">
      <dl class="resenas__cifras">
        <div><dt>Valoración en Google</dt><dd>${rating.toFixed(1)} ${estrellas(rating)}</dd><p>de ${Number(c?.total_resenas || 0).toLocaleString('es-ES')} reseñas</p></div>
        <div><dt>Por responder</dt><dd class="${porResponder ? 'destaca' : ''}">${porResponder}</dd><p>de ${datos.resenas.length} aquí</p></div>
        <div><dt>Última sincronización</dt><dd class="resenas__cifra-texto">${c?.ultima_sincronizacion ? fecha(c.ultima_sincronizacion, true) : 'Nunca'}</dd><p>Sola a las 9:10 y a las 21:10</p></div>
      </dl>
      <button type="button" class="btn btn--amber" data-r="sincronizar">Sincronizar ahora</button>
    </div>`;
  }

  function htmlAvisos() {
    const lista = [];
    if (aviso) lista.push(escapar(aviso));
    if (datos.avisoFuncion) lista.push(`<strong>Contestador sin conexión.</strong> ${escapar(datos.avisoFuncion)} Mientras tanto se ven las reseñas y se pueden ocultar, pero no proponer ni publicar respuestas.`);
    else if (datos.contestador && !datos.contestador.ia) lista.push('<strong>Sin IA.</strong> Falta la clave de OpenAI (OPENAI_API_KEY) en los secretos de su Supabase: no se pueden proponer respuestas.');
    const placeId = datos.config?.place_id || '';
    if (datos.config && !placeId.startsWith('ChIJ')) lista.push('<strong>Place ID de Google sin configurar.</strong> Ponlo en «Google Places» para traer las reseñas reales.');
    const ultimo = datos.ajustes?.ultimo_ciclo_resumen;
    if (ultimo?.errores?.length) lista.push(`<strong>Última sincronización con avisos:</strong> ${escapar(ultimo.errores[0])}`);
    return lista.length ? `<div class="avisos avisos--compactos">${lista.map((t) => `<div class="aviso">${t}</div>`).join('')}</div>` : '';
  }

  function htmlAjustes() {
    const a = datos.ajustes;
    if (!a) return '';
    const resumen = a.autorespuesta_activa ? `Automática: ${[...a.autorespuesta_estrellas].sort((x, y) => y - x).join(', ')} ★` : 'Todo con tu aprobación';
    const casilla = (nombre, texto, ayuda) => `<label class="resenas__casilla"><input type="checkbox" name="${nombre}"${a[nombre] ? ' checked' : ''}><span>${texto}${ayuda ? `<small>${ayuda}</small>` : ''}</span></label>`;
    return `<details class="resenas__plegable"><summary>Contestador <span>${escapar(resumen)}</span></summary>
      <form class="resenas__ajustes" data-form-ajustes>
        ${casilla('proponer_automatico', 'Proponer respuesta sola a cada reseña nueva', 'La IA deja un borrador en las reseñas de los últimos 60 días (hasta 10 por sincronización).')}
        ${casilla('autorespuesta_activa', 'Responder solas algunas reseñas', `Sin pasar por ti, solo con estas estrellas y con Google conectado.${googleListo() ? '' : ' <strong>Ahora Google no está conectado.</strong>'}`)}
        <fieldset class="resenas__estrellas-elegir"><legend>Estrellas que se responden solas</legend>
          ${[5, 4, 3, 2, 1].map((n) => `<label><input type="checkbox" name="estrella" value="${n}"${a.autorespuesta_estrellas?.includes(n) ? ' checked' : ''}> ${n} ★</label>`).join('')}
        </fieldset>
        ${casilla('autorespuesta_sin_texto', 'También las reseñas sin comentario', '')}
        <label class="campo">Firma<input name="firma" maxlength="120" value="${escapar(a.firma)}"></label>
        <label class="campo">Indicaciones de tono para la IA<textarea name="indicaciones" maxlength="1500" rows="3" placeholder="Ej.: tutea, menciona el arroz si lo nombran, nunca prometas descuentos.">${escapar(a.indicaciones)}</textarea></label>
        <div class="resenas__pie"><p class="error" data-error-ajustes role="alert" hidden></p><button type="submit" class="btn btn--amber btn--mini">Guardar ajustes</button></div>
      </form></details>`;
  }

  function htmlGoogle() {
    const g = datos.contestador?.google;
    if (!g) return '';
    const estado = googleListo() ? 'Conectada' : g.conectada ? 'Falta elegir la ficha' : 'Sin conectar';
    let cuerpoG;
    if (!g.configurada) {
      cuerpoG = `<p>Para publicar respuestas desde aquí, su Supabase necesita los secretos <code>GOOGLE_BUSINESS_CLIENT_ID</code> y <code>GOOGLE_BUSINESS_CLIENT_SECRET</code>, y en Google Cloud la URI de redirección <code>${escapar(g.redirect_uri || '')}</code>. Mientras, aprueba la respuesta y pulsa «Copiar y abrir en Google».</p>`;
    } else if (!g.conectada) {
      cuerpoG = `<p>Conecta la cuenta de Google que administra la ficha del negocio. Se abre Google, eliges la cuenta y vuelves aquí.</p>
        <button type="button" class="btn btn--amber btn--mini" data-r="google-conectar">Conectar cuenta de Google del negocio</button>`;
    } else {
      cuerpoG = `<p>Cuenta: <strong>${escapar(g.email || '—')}</strong> · Ficha: <strong>${escapar(g.ubicacion_nombre || g.ubicacion || 'sin elegir')}</strong>${g.ultima_sincronizacion ? ` · Leídas el ${fecha(g.ultima_sincronizacion, true)}` : ''}</p>
        ${g.ultimo_error ? `<p class="error">${escapar(g.ultimo_error)}</p>` : ''}
        ${fichas ? `<label class="filtro">Ficha <select data-ficha>${fichas.map((f) => `<option value="${escapar(f.name)}"${f.name === g.ubicacion ? ' selected' : ''}>${escapar(f.titulo || f.name)}</option>`).join('')}</select></label>` : ''}
        <div class="resenas__pie">
          <button type="button" class="btn btn--ghost btn--mini" data-r="google-fichas">${fichas ? 'Guardar ficha' : 'Cambiar de ficha'}</button>
          <button type="button" class="btn btn--ghost btn--mini" data-r="google-desconectar">Desconectar</button>
        </div>`;
    }
    return `<details class="resenas__plegable"${g.configurada && g.conectada && !g.ubicacion ? ' open' : ''}><summary>Google Business Profile <span>${estado}</span></summary>${cuerpoG}</details>`;
  }

  function htmlPlaces() {
    const c = datos.config;
    if (!c) return '';
    return `<details class="resenas__plegable"><summary>Google Places <span>${escapar(c.place_name || '')}</span></summary>
      <p>Place ID actual: <code>${escapar(c.place_id || '—')}</code>${c.place_id ? ` · <a href="https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(c.place_id)}" target="_blank" rel="noopener">Ver en Maps</a>` : ''}</p>
      <form class="resenas__fila" data-form-place><label class="campo">Nuevo Place ID<input name="placeId" placeholder="ChIJ…" autocomplete="off" spellcheck="false" required></label>
        <button type="submit" class="btn btn--ghost btn--mini">Guardar</button></form>
      <p class="cliente__nota">Búscalo en el <a href="https://developers.google.com/maps/documentation/places/web-service/place-id#find-id" target="_blank" rel="noopener">Place ID Finder</a>. La clave de Google Places (GOOGLE_PLACES_API_KEY) va en los secretos de su Supabase. Por Places, Google solo deja leer las 5 reseñas más recientes; con Business Profile conectado se leen todas.</p>
    </details>`;
  }

  function htmlResena(r) {
    const e = r.estadoRespuesta;
    const google = urlGoogle(r, datos.config?.place_id) && escapar(urlGoogle(r, datos.config?.place_id));
    const oculta = r.estado === 'oculta';
    const sinFuncion = Boolean(datos.avisoFuncion);
    const cabeza = `<div class="resena__cabeza">${estrellas(r.valoracion)}<strong>${escapar(r.nombre_cliente)}</strong>
      <small>${fecha(r.fecha)}</small>
      <span class="estado estado--${CLASE[e]}">${ETIQUETA[e]}</span>
      ${r.respuesta_automatica ? '<span class="estado">Automática</span>' : ''}
      ${oculta ? '<span class="estado estado--descartada">Oculta en la web</span>' : ''}</div>`;
    const comentario = r.comentario ? `<p class="resena__texto">${escapar(r.comentario)}</p>` : '<p class="resena__texto resena__texto--vacio">Sin comentario, solo estrellas.</p>';
    const pie = `<div class="resena__enlaces">${google ? `<a href="${google}" target="_blank" rel="noopener">Abrir en Google</a>` : ''}
      <button type="button" class="resena__enlace" data-r="web">${oculta ? 'Mostrar en la web' : 'Ocultar en la web'}</button></div>`;
    if (e === 'publicada') {
      return `<li class="resena" data-resena="${escapar(r.id)}">${cabeza}${comentario}
        <div class="resena__respuesta"><small>Respuesta${r.fecha_respuesta ? ` · ${fecha(r.fecha_respuesta)}` : ''}</small><p>${escapar(r.respuesta)}</p></div>${pie}
        <p class="error" data-error-resena role="alert" hidden></p></li>`;
    }
    const texto = r.respuesta_propuesta || '';
    const abierta = e === 'propuesta' || e === 'aprobada' || e === 'error';
    return `<li class="resena" data-resena="${escapar(r.id)}">${cabeza}${comentario}
      ${r.respuesta_error && e === 'error' ? `<p class="error">Google: ${escapar(r.respuesta_error)}</p>` : ''}
      <details class="resena__editor"${abierta ? ' open' : ''}><summary>${texto ? 'Ver la respuesta propuesta' : 'Responder'}</summary>
        <label class="campo">Respuesta${r.respuesta_modelo ? ` <small>(propuesta por ${escapar(r.respuesta_modelo)})</small>` : ''}
          <textarea data-texto rows="4" maxlength="4096" placeholder="${sinFuncion ? 'Escribe la respuesta' : 'Escribe la respuesta o pide una propuesta a la IA'}">${escapar(texto)}</textarea></label>
        <div class="resenas__fila"><input class="resena__indicacion" data-indicacion maxlength="500" placeholder="Indicación para la IA (opcional): «más corta», «menciona el postre»…"${sinFuncion ? ' disabled' : ''}>
          <button type="button" class="btn btn--ghost btn--mini" data-r="proponer"${sinFuncion ? ' disabled' : ''}>${texto ? 'Otra propuesta' : 'Proponer con IA'}</button></div>
        <div class="resena__botones">
          <button type="button" class="btn btn--amber btn--mini" data-r="aprobar"${sinFuncion ? ' disabled' : ''}>${googleListo() && r.gbp_review_name ? 'Aprobar y publicar en Google' : 'Aprobar'}</button>
          <button type="button" class="btn btn--ghost btn--mini" data-r="copiar">Copiar y abrir en Google</button>
          <button type="button" class="btn btn--ghost btn--mini" data-r="respondida"${sinFuncion ? ' disabled' : ''}>Ya la he respondido</button>
          <button type="button" class="btn btn--ghost btn--mini" data-r="guardar"${sinFuncion ? ' disabled' : ''}>Guardar borrador</button>
          ${texto ? `<button type="button" class="btn btn--ghost btn--mini" data-r="descartar"${sinFuncion ? ' disabled' : ''}>Descartar</button>` : ''}
        </div>
      </details>${pie}
      <p class="error" data-error-resena role="alert" hidden></p></li>`;
  }

  function pintar() {
    const cuenta = Object.fromEntries(FILTROS.map(([f]) => [f, datos.resenas.filter((r) => enFiltro(r, f)).length]));
    const activo = filtro || (cuenta.por_responder ? 'por_responder' : 'todas');
    const visibles = datos.resenas.filter((r) => enFiltro(r, activo));
    raiz.innerHTML = `${htmlCabecera()}${htmlAvisos()}
      <div class="resenas__plegables">${htmlAjustes()}${htmlGoogle()}${htmlPlaces()}</div>
      <div class="filtro-departamentos resenas__filtros" role="group" aria-label="Filtrar reseñas">${FILTROS.map(([f, t]) => `<button type="button" class="filtro-departamentos__boton" data-filtro="${f}" aria-pressed="${f === activo}">${t} <span>${cuenta[f]}</span></button>`).join('')}</div>
      ${visibles.length ? `<ul class="resenas__lista">${visibles.map(htmlResena).join('')}</ul>` : `<p class="cliente__vacio">${activo === 'por_responder' ? 'No queda ninguna reseña por responder.' : 'No hay reseñas aquí.'}</p>`}`;
  }

  async function cargar() {
    raiz.setAttribute('aria-busy', 'true');
    try {
      const r = await pedir('resenas');
      if (r.sinModulo) {
        raiz.innerHTML = '<p class="cliente__vacio">Este cliente no tiene reseñas de Google en su admin.</p>';
        return;
      }
      datos = r.datos;
      pintar();
    } catch (error) {
      raiz.innerHTML = `<div class="aviso"><strong>No se han podido leer las reseñas.</strong> ${escapar(error.message)}</div>`;
    } finally {
      raiz.setAttribute('aria-busy', 'false');
    }
  }

  // Ejecuta una acción con el botón deshabilitado; el error sale junto a la reseña (o en un aviso).
  async function conBoton(boton, fn, errorEn) {
    const original = boton.textContent;
    boton.disabled = true;
    boton.textContent = 'Un momento…';
    if (errorEn) errorEn.hidden = true;
    try {
      await fn();
    } catch (error) {
      if (errorEn) {
        errorEn.textContent = error.message;
        errorEn.hidden = false;
      } else {
        aviso = error.message;
        if (datos) pintar();
      }
    } finally {
      if (boton.isConnected) {
        boton.disabled = false;
        boton.textContent = original;
      }
    }
  }

  async function accionResena(boton, li) {
    const r = datos.resenas.find((x) => x.id === li.dataset.resena);
    if (!r) return;
    const error = li.querySelector('[data-error-resena]');
    const texto = () => li.querySelector('[data-texto]')?.value.trim() || '';
    const base = { resenaId: r.id };
    const tras = async (mensaje) => { aviso = mensaje; await cargar(); };
    const que = boton.dataset.r;
    if (que === 'proponer') {
      return conBoton(boton, async () => {
        const res = await pedir('resenaProponer', { ...base, indicacion: li.querySelector('[data-indicacion]').value });
        r.respuesta_propuesta = res.propuesta;
        r.estadoRespuesta = 'propuesta';
        li.querySelector('[data-texto]').value = res.propuesta || '';
        if (res.avisos?.length) { error.textContent = res.avisos.join(' '); error.hidden = false; }
      }, error);
    }
    if (que === 'guardar') return conBoton(boton, async () => { await pedir('resenaGuardar', { ...base, texto: texto() }); r.respuesta_propuesta = texto(); }, error);
    if (que === 'aprobar') {
      return conBoton(boton, async () => {
        const res = await pedir('resenaAprobar', { ...base, texto: texto() });
        await tras(res.publicada ? 'Respuesta publicada en Google.' : (res.mensaje || (res.estado === 'error' ? `Aprobada, pero Google no la ha aceptado: ${res.motivo || 'error'}` : 'Aprobada. Cópiala y respóndela en Google.')));
      }, error);
    }
    if (que === 'respondida') {
      if (!confirm('¿Marcarla como respondida? Úsalo solo si ya has publicado esta respuesta en Google.')) return undefined;
      return conBoton(boton, async () => { await pedir('resenaRespondida', { ...base, texto: texto() }); await tras('Marcada como respondida.'); }, error);
    }
    if (que === 'descartar') return conBoton(boton, async () => { await pedir('resenaDescartar', base); await tras('Borrador descartado.'); }, error);
    if (que === 'web') {
      return conBoton(boton, async () => {
        await pedir('resenaWeb', { ...base, mostrar: r.estado === 'oculta' });
        await tras(r.estado === 'oculta' ? 'Vuelve a salir en su web.' : 'Ya no sale en su web.');
      }, error);
    }
    if (que === 'copiar') {
      const t = texto();
      if (t) await navigator.clipboard?.writeText(t).catch(() => {});
      const url = urlGoogle(r, datos.config?.place_id);
      if (url) window.open(url, '_blank', 'noopener');
      if (!t) { error.textContent = 'Escribe o propón antes una respuesta.'; error.hidden = false; }
    }
    return undefined;
  }

  async function accionGeneral(boton) {
    const que = boton.dataset.r;
    if (que === 'sincronizar') {
      return conBoton(boton, async () => {
        const r = await pedir('resenasSincronizar');
        const extra = r.propuestas ? ` · ${r.propuestas} respuesta${r.propuestas === 1 ? '' : 's'} propuesta${r.propuestas === 1 ? '' : 's'}` : '';
        aviso = r.errores?.length ? `Sincronizado con avisos${extra}: ${r.errores[0]}` : `Reseñas sincronizadas desde Google${extra}.`;
        await cargar();
      });
    }
    if (que === 'google-conectar') {
      return conBoton(boton, async () => {
        const { url } = await pedir('resenasGoogleConectar', { volver: location.origin });
        if (!/^https:\/\/accounts\.google\.com\//.test(url || '')) throw new Error('Google no ha devuelto un enlace válido.');
        location.assign(url);
      });
    }
    if (que === 'google-fichas') {
      const select = raiz.querySelector('[data-ficha]');
      if (select) {
        return conBoton(boton, async () => { await pedir('resenasGoogleFicha', { ubicacion: select.value }); fichas = null; aviso = 'Ficha guardada.'; await cargar(); });
      }
      return conBoton(boton, async () => { fichas = (await pedir('resenasGoogleFichas')).ubicaciones || []; pintar(); });
    }
    if (que === 'google-desconectar') {
      if (!confirm('¿Desconectar la cuenta de Google? Las respuestas ya no se publicarán desde aquí hasta que la vuelvas a conectar.')) return undefined;
      return conBoton(boton, async () => { await pedir('resenasGoogleDesconectar'); fichas = null; aviso = 'Cuenta de Google desconectada.'; await cargar(); });
    }
    return undefined;
  }

  raiz.addEventListener('click', (e) => {
    const f = e.target.closest('[data-filtro]');
    if (f) { filtro = f.dataset.filtro; aviso = ''; pintar(); return; }
    const boton = e.target.closest('[data-r]');
    if (!boton || boton.disabled) return;
    const li = boton.closest('[data-resena]');
    if (li) accionResena(boton, li);
    else accionGeneral(boton);
  });

  raiz.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    const boton = form.querySelector('button[type="submit"]');
    if (form.matches('[data-form-ajustes]')) {
      const error = form.querySelector('[data-error-ajustes]');
      const f = form.elements;
      const ajustes = {
        proponer_automatico: f.proponer_automatico.checked,
        autorespuesta_activa: f.autorespuesta_activa.checked,
        autorespuesta_estrellas: [...form.querySelectorAll('[name="estrella"]:checked')].map((c) => Number(c.value)),
        autorespuesta_sin_texto: f.autorespuesta_sin_texto.checked,
        firma: f.firma.value,
        indicaciones: f.indicaciones.value,
      };
      conBoton(boton, async () => { const r = await pedir('resenasAjustes', { ajustes }); datos.ajustes = { ...datos.ajustes, ...r.ajustes }; aviso = 'Ajustes del contestador guardados.'; pintar(); }, error);
    }
    if (form.matches('[data-form-place]')) {
      conBoton(boton, async () => { await pedir('resenasPlaceId', { placeId: form.elements.placeId.value }); aviso = 'Place ID guardado. Pulsa «Sincronizar ahora».'; await cargar(); });
    }
  });

  cargar();
}
