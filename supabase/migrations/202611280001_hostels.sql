create table if not exists public.hostels (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists hostels_name_lower_idx
  on public.hostels (lower(name));

alter table public.customer_directory
  add column if not exists hostel_id uuid references public.hostels(id) on delete set null;

create index if not exists customer_directory_hostel_id_idx
  on public.customer_directory (hostel_id);

alter table public.hostels enable row level security;
drop policy if exists "Staff and admins can manage hostels" on public.hostels;
create policy "Staff and admins can manage hostels"
  on public.hostels
  for all
  to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('staff', 'admin')
  ))
  with check (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('staff', 'admin')
  ));

grant select, insert, update, delete on public.hostels to authenticated;
notify pgrst, 'reload schema';
