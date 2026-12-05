-- PRÉSTAMOS FLASH: recepción privada de solicitudes.
-- Ejecutar en Supabase SQL Editor del proyecto que se confirme como destino.

create table if not exists public.solicitudes_prestamo (
  id uuid primary key,
  codigo_solicitud text not null unique,
  datos jsonb not null,
  archivos jsonb not null default '{}'::jsonb,
  estado text not null default 'recibida' check (estado in ('recibida','en_revision','aprobada','rechazada','cerrada')),
  consentimiento_fecha timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.solicitudes_prestamo enable row level security;
revoke all on table public.solicitudes_prestamo from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'solicitudes-privadas',
  'solicitudes-privadas',
  false,
  8388608,
  array['image/jpeg','image/png','image/webp','application/pdf']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 8388608,
  allowed_mime_types = excluded.allowed_mime_types;

-- No se crean políticas para anon/authenticated: las escrituras se realizan
-- exclusivamente desde la Edge Function usando la clave secreta del servidor.
