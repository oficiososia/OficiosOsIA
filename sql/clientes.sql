-- Clientes de OficiosOsIA: el panel ya NO guarda clientes ni sus claves. La lista de clientes y
-- sus credenciales salen del .env del portátil de Pablo (Clientes, Paneles y Superadmin lo cargan
-- en el navegador) y la clave secreta de cada Supabase se saca al momento con su token sbp_.
-- Este SQL borra la tabla antigua, con las claves cifradas que quedaban guardadas.
-- Se pega en el SQL Editor del proyecto Supabase del panel. Se puede repetir sin romper nada.

drop table if exists public.clientes;
