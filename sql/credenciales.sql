-- El .env de clientes del panel (uno para todo el equipo), cifrado, para que salga cargado al iniciar sesión en el panel.
-- Se pega entero en el SQL Editor de producción. Se puede repetir sin romper nada.
--
-- Lo cifra el panel antes de guardarlo (AES-256-GCM) con una clave que sale de un secreto que vive solo
-- en Vercel: con una copia de esta base de datos no se pueden leer las claves de los clientes.

create table if not exists public.credenciales_env (
  usuario     text primary key,
  sobre       jsonb not null check (sobre->>'v' = '1' and sobre ? 'sal' and sobre ? 'iv' and sobre ? 'datos'),
  editada_en  timestamptz not null default now()
);

-- RLS activada sin políticas: con la clave pública no se lee nada. Solo entra el panel (clave secreta).
alter table public.credenciales_env enable row level security;
revoke all on public.credenciales_env from anon, authenticated;
grant all on public.credenciales_env to service_role;
