-- Lo que gastan los proyectos propios (OficiosOsIA y Nexo), para sus tarjetas de Clientes › Control de gasto.
-- Se pega entero en el SQL Editor de producción. Se puede repetir sin romper nada.

create table if not exists public.gastos_propios (
  id          uuid primary key default gen_random_uuid(),
  proyecto    text not null check (proyecto in ('oficiososia', 'nexo')),
  nombre      text not null check (char_length(nombre) between 1 and 80),
  importe     numeric(10, 2) not null check (importe > 0),
  moneda      text not null default 'EUR' check (moneda in ('EUR', 'USD')),
  -- mensual: cuenta cada mes; anual: una doceava parte cada mes; puntual: solo el mes de «desde».
  ciclo       text not null default 'mensual' check (ciclo in ('mensual', 'anual', 'puntual')),
  desde       date not null default current_date,
  hasta       date,
  creado_por  text,
  creado_en   timestamptz not null default now()
);

-- RLS activada sin políticas: con la clave pública no se lee nada. Solo entra el panel (clave secreta).
alter table public.gastos_propios enable row level security;
revoke all on public.gastos_propios from anon, authenticated;
grant all on public.gastos_propios to service_role;

-- Para que la API del panel vea la tabla al momento.
notify pgrst, 'reload schema';
