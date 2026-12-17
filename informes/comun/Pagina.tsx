// Clientes › Informes: los informes del Super Admin de un cliente, con su propio código (registro,
// fuentes, modelos, diapositivas y PDF), dentro del panel. A la izquierda, los informes por sección;
// arriba, el mes (o las fechas) y, al elegir uno, su vista previa con «Descargar PDF» y «Descargar CSV».
// Es la página /super-admin/informes del cliente sin su maqueta (shadcn).
import { createContext, Suspense, lazy, useContext, useMemo, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { GeneradorTabla } from "@/components/informes/GeneradorTabla";
import { esMesIso, mesesPorDefecto, mesAnteriorA, textoMes, textoPeriodo, type OpcionMes, type Periodo } from "@/lib/informes/periodo";
import { INFORMES, SECCIONES_INFORME, type DefinicionInforme, type PropsGeneradorInforme } from "@/lib/informes/registro";
import { MarcoInforme } from "./ui";

const dos = (n: number) => String(n).padStart(2, "0");
export const hoyLocal = (d = new Date()) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;

/** El mes entero como rango: «2026-02» → 1 al 28 de febrero. */
export function rangoDelMes(mes: string): { desde: string; hasta: string } {
  const [a, m] = mes.split("-").map(Number);
  return { desde: `${mes}-01`, hasta: `${mes}-${dos(new Date(a, m, 0).getDate())}` };
}

/** Meses que se pueden elegir para un informe (los suyos o los de por defecto) y el de por defecto. */
export function mesesDe(def: DefinicionInforme, hoy: string): { meses: OpcionMes[]; porDefecto: string } {
  const meses = def.meses ? def.meses(hoy) : mesesPorDefecto(hoy);
  const porDefecto = def.mesPorDefecto ? def.mesPorDefecto(hoy) : mesAnteriorA(hoy);
  return { meses, porDefecto: meses.some((m) => m.clave === porDefecto) ? porDefecto : (meses[0]?.clave ?? porDefecto) };
}

/** Periodo con el que se genera el informe: el mes de la página si ese informe lo admite. */
export function periodoDe(def: DefinicionInforme, hoy: string, mes: string, rango: { desde: string; hasta: string } | null): Periodo {
  if (def.periodo === "ninguno") return { tipo: "ninguno" };
  if (def.periodo === "rango") return { tipo: "rango", ...(rango ?? rangoDelMes(mes)) };
  const { meses, porDefecto } = mesesDe(def, hoy);
  return { tipo: "mes", mes: meses.some((m) => m.clave === mes) ? mes : porDefecto };
}

const Contexto = createContext<{ def: DefinicionInforme; selector: ReactNode } | null>(null);

function MarcoPagina({ acciones, children }: { acciones: ReactNode; children: ReactNode }) {
  const c = useContext(Contexto);
  if (!c) return null;
  return (
    <MarcoInforme
      titulo={c.def.titulo}
      descripcion={
        <>
          {c.def.descripcion}
          {c.def.origen ? ` En su admin: ${c.def.origen.etiqueta}.` : ""}
        </>
      }
      controles={
        <>
          {c.selector}
          {acciones}
        </>
      }
    >
      {children}
    </MarcoInforme>
  );
}

const cargados = new Map<string, LazyExoticComponent<ComponentType<PropsGeneradorInforme>>>();
function componenteDe(def: DefinicionInforme) {
  if (def.generador.tipo !== "componente") return null;
  let c = cargados.get(def.id);
  if (!c) {
    c = lazy(def.generador.cargar);
    cargados.set(def.id, c);
  }
  return c;
}

function Generador({ def, periodo, hoy }: { def: DefinicionInforme; periodo: Periodo; hoy: string }) {
  if (def.generador.tipo === "tabla") return <GeneradorTabla key={def.id} definicion={def} periodo={periodo} hoy={hoy} Marco={MarcoPagina} />;
  const C = componenteDe(def)!;
  return (
    <Suspense fallback={<p className="inf-cargando">Cargando el informe…</p>}>
      <C key={def.id} periodo={periodo} hoy={hoy} Marco={MarcoPagina} />
    </Suspense>
  );
}

export interface PropsPagina {
  /** Nombre del cliente («Casa Tomás»). */
  cliente: string;
  /** Informe abierto al entrar (de la URL del panel) y aviso al cambiar. */
  inicial?: string | null;
  alElegir?: (id: string) => void;
  hoy?: string;
}

function Pagina({ cliente, inicial, alElegir, hoy = hoyLocal() }: PropsPagina) {
  const grupos = useMemo(
    () => SECCIONES_INFORME.map((s) => ({ seccion: s, informes: INFORMES.filter((i) => i.seccion === s.id) })).filter((g) => g.informes.length),
    [],
  );
  const [id, setId] = useState<string>(() => (inicial && INFORMES.some((i) => i.id === inicial) ? inicial : INFORMES[0]?.id) ?? "");
  const def = INFORMES.find((i) => i.id === id) ?? null;
  const [mes, setMes] = useState(() => mesAnteriorA(hoy));
  const [rango, setRango] = useState<{ desde: string; hasta: string } | null>(null);

  const elegir = (nuevo: string) => {
    setId(nuevo);
    alElegir?.(nuevo);
  };

  let selector: ReactNode = null;
  let periodo: Periodo = { tipo: "ninguno" };
  if (def) {
    periodo = periodoDe(def, hoy, mes, rango);
    if (def.periodo === "mes" && periodo.tipo === "mes") {
      const { meses } = mesesDe(def, hoy);
      const i = meses.findIndex((m) => m.clave === periodo.mes);
      selector = (
        <span className="inf-mes">
          <button type="button" className="btn btn--ghost btn--mini" aria-label="Mes anterior" disabled={i < 0 || i >= meses.length - 1} onClick={() => setMes(meses[i + 1].clave)}>◀</button>
          <select aria-label="Mes del informe" value={periodo.mes} onChange={(e) => setMes(e.target.value)}>
            {meses.map((m) => <option key={m.clave} value={m.clave}>{m.etiqueta}</option>)}
          </select>
          <button type="button" className="btn btn--ghost btn--mini" aria-label="Mes siguiente" disabled={i <= 0} onClick={() => setMes(meses[i - 1].clave)}>▶</button>
        </span>
      );
    } else if (def.periodo === "rango" && periodo.tipo === "rango") {
      const r = periodo;
      const cambiar = (campo: "desde" | "hasta", v: string) => {
        const nuevo = { desde: r.desde, hasta: r.hasta, [campo]: v };
        if (/^\d{4}-\d{2}-\d{2}$/.test(nuevo.desde) && /^\d{4}-\d{2}-\d{2}$/.test(nuevo.hasta) && nuevo.desde <= nuevo.hasta) setRango(nuevo);
      };
      selector = (
        <span className="inf-mes">
          <select aria-label="Mes del informe" value={esMesIso(r.desde.slice(0, 7)) && rangoDelMes(r.desde.slice(0, 7)).hasta === r.hasta && r.desde.endsWith("-01") ? r.desde.slice(0, 7) : ""}
            onChange={(e) => { if (e.target.value) { setMes(e.target.value); setRango(null); } }}>
            <option value="">Otras fechas</option>
            {mesesPorDefecto(hoy).map((m) => <option key={m.clave} value={m.clave}>{`Todo ${textoMes(m.clave)}`}</option>)}
          </select>
          <input type="date" aria-label="Desde" value={r.desde} max={r.hasta} onChange={(e) => cambiar("desde", e.target.value)} />
          <input type="date" aria-label="Hasta" value={r.hasta} min={r.desde} onChange={(e) => cambiar("hasta", e.target.value)} />
        </span>
      );
    }
  }

  return (
    <div className="inf-pagina">
      <label className="inf-selector-movil">
        <span>Informe</span>
        <select value={id} onChange={(e) => elegir(e.target.value)}>
          {grupos.map((g) => (
            <optgroup key={g.seccion.id} label={g.seccion.titulo}>
              {g.informes.map((i) => <option key={i.id} value={i.id}>{i.titulo}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <nav className="inf-lista" aria-label={`Informes de ${cliente}`}>
        {grupos.map((g) => (
          <section key={g.seccion.id}>
            <h3>{g.seccion.titulo}</h3>
            <ul>
              {g.informes.map((i) => (
                <li key={i.id}>
                  <button type="button" className={i.id === id ? "inf-lista__item activo" : "inf-lista__item"} aria-current={i.id === id ? "true" : undefined} onClick={() => elegir(i.id)}>
                    <span>{i.titulo}</span>
                    <small>{i.periodo === "mes" ? "Por meses" : i.periodo === "rango" ? "Por fechas" : "Sin fechas"} · {i.formatos.map((f) => f.toUpperCase()).join(" y ")}</small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
      <div className="inf-detalle">
        {def ? (
          <Contexto.Provider value={{ def, selector }}>
            <Generador key={`${def.id}:${textoPeriodo(periodo)}`} def={def} periodo={periodo} hoy={hoy} />
          </Contexto.Provider>
        ) : (
          <p className="inf-estado">Este cliente no tiene informes.</p>
        )}
      </div>
    </div>
  );
}

const consultas = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });

export function PaginaInformes(props: PropsPagina) {
  return (
    <QueryClientProvider client={consultas}>
      <MemoryRouter initialEntries={["/super-admin/informes"]}>
        <Pagina {...props} />
      </MemoryRouter>
      <Toaster position="bottom-right" theme="dark" richColors closeButton />
    </QueryClientProvider>
  );
}

export const listaInformes = () => INFORMES.map((i) => ({ id: i.id, titulo: i.titulo, seccion: i.seccion, periodo: i.periodo, formatos: i.formatos }));
export const vaciarCache = () => consultas.clear();
