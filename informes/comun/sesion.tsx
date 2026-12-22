// Sustituye a useAuth y useSuperAdmin del admin del cliente: en el panel quien mira es Miguel o Pablo,
// que ven los informes como su super admin (el servidor los pide en su nombre). Sin esto, el paquete
// arrastraría la sesión del admin y todas sus páginas.
import type { ReactNode } from "react";

export const SuperAdminProvider = ({ children }: { children: ReactNode }) => <>{children}</>;
export const useSuperAdmin = () => ({ isSuperAdmin: true, loading: false, verificado: true });

export const AuthProvider = ({ children }: { children: ReactNode }) => <>{children}</>;
const sesion = {
  user: null,
  session: null,
  loading: false,
  signOut: async () => {},
  signIn: async () => ({ error: null }),
};
export const useAuth = () => sesion as never;
export const useUsuarioIdOpcional = (): string | null => null;
