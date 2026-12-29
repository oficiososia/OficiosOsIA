-- El .env de clientes de cada persona, cifrado, para abrirlo desde cualquier dispositivo.
-- Se pega entero en el SQL Editor de producción. Se puede repetir sin romper nada.
--
-- El navegador cifra el .env (AES-256-GCM) con una clave que sale de una contraseña (PBKDF2-SHA256,
-- 600.000 vueltas). Aquí solo llega el sobre cifrado; la contraseña no sale nunca del navegador, así
-- que ni el panel, ni Supabase, ni Vercel pueden leer las claves de los clientes.

create table if not exists public.credenciales_env (
  usuario     text primary key,
  sobre       jsonb not null check (sobre->>'v' = '1' and sobre ? 'sal' and sobre ? 'iv' and sobre ? 'datos'),
  editada_en  timestamptz not null default now()
);

-- RLS activada sin políticas: con la clave pública no se lee nada. Solo entra el panel (clave secreta).
alter table public.credenciales_env enable row level security;
revoke all on public.credenciales_env from anon, authenticated;
grant all on public.credenciales_env to service_role;
