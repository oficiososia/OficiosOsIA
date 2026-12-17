// Punto de entrada del paquete de informes de un cliente (lo construye scripts/informes.mjs).
// site/panel/informes-cliente.js lo carga con import() y llama a `montar`.
import { createRoot, type Root } from "react-dom/client";
import { configurarConexion, type Conexion } from "./conexion";
import { listaInformes, PaginaInformes, vaciarCache, type PropsPagina } from "./Pagina";

let raiz: Root | null = null;
let contenedorActual: Element | null = null;

export function montar(contenedor: Element, conexion: Conexion, props: PropsPagina): () => void {
  // Cada vez que se abre (o se pulsa «Recargar») se leen los datos de nuevo.
  vaciarCache();
  configurarConexion(conexion);
  if (!raiz || contenedorActual !== contenedor) {
    raiz?.unmount();
    raiz = createRoot(contenedor);
    contenedorActual = contenedor;
  }
  raiz.render(<PaginaInformes key={conexion.url} {...props} />);
  return () => {
    raiz?.unmount();
    raiz = null;
    contenedorActual = null;
  };
}

export { listaInformes };
