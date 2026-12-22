-- Espacio propio del panel (sustituye a Notion y Linear).
-- Se pega entero en el SQL Editor del proyecto Supabase del panel. Se puede repetir sin romper nada.
--
-- Todo vive en una tabla, como en Notion: cada cosa es una «página».
--   tipo 'pagina' → documento con bloques (contenido).
--   tipo 'base'   → base de datos: su esquema (propiedades y vistas) va en «esquema».
--   tipo 'caja'   → caja fuerte: su contenido va cifrado en «caja» (ver sql/caja-fuerte.sql).
--   Las filas de una base son páginas con base_id = la base y sus valores en «propiedades».
--   Una base con «prefijo» (p. ej. OSI) numera sus filas: OSI-1, OSI-2… (issues tipo Linear).
-- El panel entra con la clave secreta (service_role) desde las funciones de Vercel; la RLS
-- está activada sin políticas, así que nadie más puede leer ni escribir con la clave pública.

create extension if not exists pgcrypto;

create table if not exists public.espacio_paginas (
  id              uuid primary key default gen_random_uuid(),
  tipo            text not null default 'pagina' check (tipo in ('pagina', 'base', 'caja')),
  padre_id        uuid references public.espacio_paginas(id) on delete cascade,
  base_id         uuid references public.espacio_paginas(id) on delete cascade,
  titulo          text not null default '' check (char_length(titulo) <= 300),
  icono           text not null default '' check (char_length(icono) <= 16),
  contenido       jsonb not null default '[]'::jsonb,
  esquema         jsonb,
  propiedades     jsonb not null default '{}'::jsonb,
  caja            jsonb,
  numero          integer,
  orden           double precision not null default 0,
  archivada       boolean not null default false,
  version         integer not null default 1,
  creada_por      text not null default '',
  editada_por     text not null default '',
  creada_en       timestamptz not null default now(),
  editada_en      timestamptz not null default now(),
  constraint espacio_base_es_base check (base_id is null or padre_id = base_id)
);

-- Bases creadas antes de la caja fuerte: se pone al día (no hace nada si ya lo está).
alter table public.espacio_paginas add column if not exists caja jsonb;
alter table public.espacio_paginas drop constraint if exists espacio_paginas_tipo_check;
alter table public.espacio_paginas add constraint espacio_paginas_tipo_check check (tipo in ('pagina', 'base', 'caja'));
alter table public.espacio_paginas drop constraint if exists espacio_caja_cifrada;
alter table public.espacio_paginas add constraint espacio_caja_cifrada check (
  (tipo = 'caja' and contenido = '[]'::jsonb and esquema is null and base_id is null
     and (caja is null or (caja->>'v' = '1' and caja ? 'datos' and caja ? 'clave' and caja ? 'iv')))
  or (tipo <> 'caja' and caja is null)
);

create index if not exists espacio_paginas_padre on public.espacio_paginas (padre_id, orden) where base_id is null;
create index if not exists espacio_paginas_base on public.espacio_paginas (base_id, orden) where base_id is not null;
create unique index if not exists espacio_paginas_numero on public.espacio_paginas (base_id, numero) where numero is not null;
create index if not exists espacio_paginas_titulo on public.espacio_paginas using gin (to_tsvector('spanish', titulo));

-- Comentarios de cualquier página o fila (issues incluidos).
create table if not exists public.espacio_comentarios (
  id         uuid primary key default gen_random_uuid(),
  pagina_id  uuid not null references public.espacio_paginas(id) on delete cascade,
  autor      text not null,
  texto      text not null check (char_length(texto) between 1 and 5000),
  creado_en  timestamptz not null default now()
);
create index if not exists espacio_comentarios_pagina on public.espacio_comentarios (pagina_id, creado_en);

-- Cada guardado sube la versión: así, si Miguel y Pablo editan a la vez, el segundo
-- recibe un aviso en vez de pisar lo del primero.
create or replace function public.espacio_al_editar() returns trigger
language plpgsql as $$
begin
  new.version := old.version + 1;
  new.editada_en := now();
  new.id := old.id;
  new.creada_en := old.creada_en;
  new.creada_por := old.creada_por;
  new.numero := old.numero;
  return new;
end $$;

drop trigger if exists espacio_al_editar on public.espacio_paginas;
create trigger espacio_al_editar before update on public.espacio_paginas
  for each row execute function public.espacio_al_editar();

-- Numeración de las filas de las bases con prefijo (OSI-1, OSI-2…).
create or replace function public.espacio_al_crear() returns trigger
language plpgsql as $$
begin
  if new.base_id is not null
     and coalesce((select esquema->>'prefijo' from public.espacio_paginas where id = new.base_id), '') <> '' then
    perform pg_advisory_xact_lock(hashtext(new.base_id::text));
    select coalesce(max(numero), 0) + 1 into new.numero from public.espacio_paginas where base_id = new.base_id;
  else
    new.numero := null;
  end if;
  new.version := 1;
  return new;
end $$;

drop trigger if exists espacio_al_crear on public.espacio_paginas;
create trigger espacio_al_crear before insert on public.espacio_paginas
  for each row execute function public.espacio_al_crear();

alter table public.espacio_paginas enable row level security;
alter table public.espacio_comentarios enable row level security;
revoke all on public.espacio_paginas, public.espacio_comentarios from anon, authenticated;
grant all on public.espacio_paginas, public.espacio_comentarios to service_role;

-- La caja fuerte (tipo 'caja') tiene además sus propias reglas: ver sql/caja-fuerte.sql.
