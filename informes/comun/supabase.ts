// Sustituye a src/integrations/supabase/client.ts del admin del cliente: el mismo `supabase` de
// supabase-js, pero con las peticiones saliendo por el panel (./conexion.ts). Se crea cuando se
// sabe de qué cliente es (al elegirlo en Clientes › Informes).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { conexionActual, fetchPorElPanel } from "./conexion";

let cliente: SupabaseClient | null = null;
let urlCliente = "";

function real(): SupabaseClient {
  const { url } = conexionActual();
  if (!cliente || urlCliente !== url) {
    // La clave pública da igual: el panel pone la secreta del cliente en el servidor.
    cliente = createClient(url, "panel-oficiososia", {
      global: { fetch: fetchPorElPanel },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    urlCliente = url;
  }
  return cliente;
}

export const supabase = new Proxy({} as SupabaseClient, {
  get(_objetivo, prop) {
    const c = real();
    const v = (c as unknown as Record<string | symbol, unknown>)[prop];
    return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(c) : v;
  },
});
