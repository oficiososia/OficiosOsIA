-- Clientes de OficiosOsIA: cada uno con la base de datos (Supabase) de su admin.
-- Desde la pestaña «Clientes» del panel se gestionan sus usuarios, tickets, auditoría, tráfico,
-- logs e informes, leyendo y escribiendo directamente en su base de datos. Su Super Admin se
-- queda solo con «Control del Panel» (los módulos).
-- Se pega en el SQL Editor del proyecto Supabase del panel. Se puede repetir sin romper nada.
-- La clave secreta del cliente se guarda cifrada (AES-256-GCM con CONEXIONES_SECRETO, que solo
-- está en Vercel): con lo que hay en esta tabla no se puede entrar en la base del cliente.

create table if not exists public.clientes (
  id            uuid primary key default gen_random_uuid(),
  nombre        text not null check (char_length(nombre) between 1 and 120),
  proyecto_id   uuid references public.proyectos(id) on delete set null,  -- su oficina, si la tiene
  web           text check (web is null or web ~ '^https://'),
  admin_url     text check (admin_url is null or admin_url ~ '^https://'),
  supabase_url  text not null check (supabase_url ~ '^https://[a-z0-9-]+\.supabase\.co$'),
  clave         text not null,                     -- clave secreta cifrada (v1.iv.cifrado)
  pista         text not null default '',          -- últimos caracteres, para reconocerla
  orden         integer,
  creada_por    text not null default '',
  creada_en     timestamptz not null default now(),
  editada_en    timestamptz not null default now()
);
drop trigger if exists clientes_editada on public.clientes;
create trigger clientes_editada before update on public.clientes for each row execute function public.panel_editada();
alter table public.clientes enable row level security;
