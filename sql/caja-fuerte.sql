-- Caja fuerte de la Wiki: páginas cuyo contenido se guarda cifrado.
-- Se pega entero en el SQL Editor de producción. Se puede repetir sin romper nada.
--
-- El navegador cifra el contenido (AES-256-GCM) con una clave que sale de la contraseña de la
-- caja (PBKDF2-SHA256, 600.000 vueltas). Aquí solo llega el sobre cifrado, en la columna «caja».
-- La contraseña no sale nunca del navegador: ni el panel, ni Supabase, ni Vercel pueden leerla.
-- El título y el icono de la caja sí quedan a la vista (salen en el árbol y en la búsqueda).

alter table public.espacio_paginas add column if not exists caja jsonb;

alter table public.espacio_paginas drop constraint if exists espacio_paginas_tipo_check;
alter table public.espacio_paginas add constraint espacio_paginas_tipo_check
  check (tipo in ('pagina', 'base', 'caja'));

-- Una caja fuerte nunca guarda contenido en claro, y solo las cajas llevan sobre cifrado.
alter table public.espacio_paginas drop constraint if exists espacio_caja_cifrada;
alter table public.espacio_paginas add constraint espacio_caja_cifrada check (
  (tipo = 'caja' and contenido = '[]'::jsonb and esquema is null and base_id is null
     and (caja is null or (caja->>'v' = '1' and caja ? 'datos' and caja ? 'clave' and caja ? 'iv')))
  or (tipo <> 'caja' and caja is null)
);

-- Dentro de una caja fuerte no puede haber subpáginas ni comentarios (irían sin cifrar).
create or replace function public.espacio_caja_sin_hijos() returns trigger
language plpgsql as $$
begin
  if new.padre_id is not null and exists (select 1 from public.espacio_paginas where id = new.padre_id and tipo = 'caja') then
    raise exception 'Dentro de una caja fuerte no puede haber páginas.';
  end if;
  return new;
end $$;
drop trigger if exists espacio_caja_sin_hijos on public.espacio_paginas;
create trigger espacio_caja_sin_hijos before insert or update of padre_id on public.espacio_paginas
  for each row execute function public.espacio_caja_sin_hijos();

create or replace function public.espacio_caja_sin_comentarios() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from public.espacio_paginas where id = new.pagina_id and tipo = 'caja') then
    raise exception 'Una caja fuerte no admite comentarios.';
  end if;
  return new;
end $$;
drop trigger if exists espacio_caja_sin_comentarios on public.espacio_comentarios;
create trigger espacio_caja_sin_comentarios before insert on public.espacio_comentarios
  for each row execute function public.espacio_caja_sin_comentarios();

-- Una caja no puede dejar de serlo (su contenido quedaría vacío) ni una página volverse caja.
create or replace function public.espacio_caja_tipo_fijo() returns trigger
language plpgsql as $$
begin
  if (old.tipo = 'caja') <> (new.tipo = 'caja') then
    raise exception 'Una caja fuerte no puede dejar de serlo ni una página convertirse en caja.';
  end if;
  return new;
end $$;
drop trigger if exists espacio_caja_tipo_fijo on public.espacio_paginas;
create trigger espacio_caja_tipo_fijo before update of tipo on public.espacio_paginas
  for each row execute function public.espacio_caja_tipo_fijo();
