// Piezas de interfaz que sustituyen a las del admin del cliente (shadcn + Tailwind) dentro del panel:
// mismas exportaciones y mismas props, con las clases del panel. Las diapositivas y los PDF no pasan
// por aquí: son los componentes del cliente, tal cual (estilos en línea).
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

const unir = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ── @/components/ui/button ──
type PropsBoton = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string; asChild?: boolean };
export function Button({ variant, size: _size, asChild: _asChild, className: _className, type = "button", ...props }: PropsBoton) {
  const clase = variant === "outline" || variant === "ghost" || variant === "secondary" ? "btn btn--ghost btn--mini" : "btn btn--amber btn--mini";
  return <button type={type} className={clase} {...props} />;
}
export const buttonVariants = () => "btn btn--ghost btn--mini";

// ── @/components/informes/MarcoInforme ──
export function MarcoInforme({ titulo, descripcion, controles, children, testId }: { titulo: ReactNode; descripcion: ReactNode; controles: ReactNode; children: ReactNode; testId?: string; enDialogo?: boolean; fuenteLista?: boolean; className?: string }) {
  return (
    <div className="inf-marco">
      <div className="inf-marco__cabeza">
        <div className="inf-marco__titulo">
          <h3>{titulo}</h3>
          <p>{descripcion}</p>
        </div>
        <div className="inf-marco__controles">{controles}</div>
      </div>
      <div className="inf-marco__vista" data-testid={testId}>
        {children}
      </div>
    </div>
  );
}

export function EstadoVistaPrevia({
  error,
  onReintentar,
  cargando,
  motivoVacio,
  pista = "Prueba con otro mes.",
  children,
}: {
  error: unknown;
  onReintentar: () => void;
  cargando: boolean;
  motivoVacio: string | null;
  pista?: string;
  children: ReactNode;
}) {
  if (error) {
    const texto = error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : String(error);
    return (
      <div className="inf-estado inf-estado--error" role="alert">
        <p><strong>No se han podido leer los datos del informe.</strong></p>
        <p>{texto}</p>
        <button type="button" className="btn btn--ghost btn--mini" onClick={onReintentar}>Reintentar</button>
      </div>
    );
  }
  if (cargando) return <>{[0, 1].map((i) => <div key={i} className="inf-esqueleto" aria-hidden />)}<p className="inf-cargando" aria-live="polite">Leyendo sus datos…</p></>;
  if (motivoVacio !== null) {
    return (
      <div className="inf-estado">
        <p><strong>No hay datos para este informe</strong></p>
        <p>{motivoVacio}{pista ? ` ${pista}` : ""}</p>
      </div>
    );
  }
  return <>{children}</>;
}

export function BotonDescargarPdf({ disabled, exportando, texto, onClick }: { disabled: boolean; exportando: boolean; texto: string; onClick: () => void }) {
  return (
    <button type="button" className="btn btn--amber btn--mini" disabled={disabled || exportando} onClick={onClick}>
      {texto}
    </button>
  );
}

// No se usa desde el panel (el mes se elige arriba), pero el módulo lo exporta.
export function SelectorMes({ mes, meses, onCambio }: { mes: string; meses: { clave: string; etiqueta: string }[]; onCambio: (m: string) => void }) {
  return (
    <select value={mes} onChange={(e) => onCambio(e.target.value)}>
      {meses.map((m) => <option key={m.clave} value={m.clave}>{m.etiqueta}</option>)}
    </select>
  );
}

// ── DiapositivaEscalada (trafico-web/informe o informes/diapositivas) ──
const ANCHO = 1280;
const ALTO = 720;
export function DiapositivaEscalada({ children, indice }: { children: ReactNode; indice: number }) {
  const [caja, setCaja] = useState<HTMLDivElement | null>(null);
  const [ancho, setAncho] = useState(0);
  useEffect(() => {
    if (!caja) return;
    const medir = () => setAncho(caja.clientWidth);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(caja);
    return () => observador.disconnect();
  }, [caja]);
  const escala = ancho > 0 ? ancho / ANCHO : 1;
  return (
    <div ref={setCaja} className="inf-diapositiva" data-testid={`diapositiva-${indice + 1}`} style={{ aspectRatio: `${ANCHO} / ${ALTO}` }}>
      <div style={{ position: "absolute", left: 0, top: 0, transformOrigin: "top left", width: ANCHO, height: ALTO, transform: `scale(${escala})` }}>{children}</div>
    </div>
  );
}

// ── @/components/facturas/shared/VisorPdf ──
export function VisorPdf({ fuente, titulo }: { fuente: Blob | string; titulo?: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (typeof fuente === "string") {
      setUrl(fuente);
      return;
    }
    const u = URL.createObjectURL(fuente);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [fuente]);
  return url ? <iframe className="inf-pdf" title={titulo || "PDF"} src={url} /> : null;
}

// ── react-router-dom (solo Link) ──
export function Link({ children, to: _to, ...props }: { children: ReactNode; to: string; className?: string }) {
  return <span {...props}>{children}</span>;
}

export { unir };
