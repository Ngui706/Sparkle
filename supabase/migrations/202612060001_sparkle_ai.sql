create table if not exists public.sparkle_ai_conversations (
  id uuid primary key default gen_random_uuid(),
  guest_key uuid not null,
  user_id uuid references auth.users(id) on delete set null,
  status text not null default 'open' check (status in ('open','human_requested','staff_replied','closed')),
  booking_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sparkle_ai_conversations_updated_idx on public.sparkle_ai_conversations(updated_at desc);

create table if not exists public.sparkle_ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.sparkle_ai_conversations(id) on delete cascade,
  sender text not null check (sender in ('customer','assistant','staff')),
  content text not null check (char_length(content) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists sparkle_ai_messages_conversation_idx on public.sparkle_ai_messages(conversation_id, created_at);

create table if not exists public.sparkle_ai_knowledge (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 160),
  content text not null check (char_length(content) between 1 and 5000),
  category text not null default 'FAQ',
  active boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sparkle_ai_booking_requests (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.sparkle_ai_conversations(id) on delete cascade,
  customer_id uuid references auth.users(id) on delete set null,
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  phone text not null check (char_length(phone) between 7 and 30),
  service_name text not null check (char_length(service_name) between 1 and 160),
  quantity text not null check (char_length(quantity) between 1 and 120),
  preferred_date date not null,
  location text not null check (char_length(location) between 1 and 500),
  notes text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  staff_note text not null default '',
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists sparkle_ai_booking_requests_status_idx on public.sparkle_ai_booking_requests(status, created_at desc);
create unique index if not exists sparkle_ai_booking_requests_conversation_uidx on public.sparkle_ai_booking_requests(conversation_id);
create unique index if not exists sparkle_ai_knowledge_title_lower_uidx on public.sparkle_ai_knowledge(lower(title));

create table if not exists public.sparkle_ai_rate_limits (
  guest_key uuid primary key,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0
);
alter table public.sparkle_ai_rate_limits enable row level security;

create or replace function public.sparkle_ai_allow_request(p_guest_key uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare current_count integer;
begin
  insert into public.sparkle_ai_rate_limits(guest_key, window_started_at, request_count)
  values (p_guest_key, now(), 1)
  on conflict (guest_key) do update set
    request_count = case when public.sparkle_ai_rate_limits.window_started_at < now() - interval '1 minute' then 1 else public.sparkle_ai_rate_limits.request_count + 1 end,
    window_started_at = case when public.sparkle_ai_rate_limits.window_started_at < now() - interval '1 minute' then now() else public.sparkle_ai_rate_limits.window_started_at end
  returning request_count into current_count;
  return current_count <= 12;
end;
$$;
revoke all on function public.sparkle_ai_allow_request(uuid) from public, anon, authenticated;
grant execute on function public.sparkle_ai_allow_request(uuid) to service_role;

insert into public.sparkle_ai_knowledge(title, category, content)
select seed.title, seed.category, seed.content
from (values
  ('Location and contact', 'Business', 'Sparkle Laundry is at Operation House, 3Km from Karatina University. Call 0714 884 592 or email vundingui844@gmail.com. The team serves Karatina University hostels, staff residences, Karatina town and nearby estates.'),
  ('Services and listed prices', 'Services', 'Wash and fold is listed at KSh 100 per kg with a 3 kg minimum. Light duvets are KSh 200, heavy duvets KSh 250, mats and carpets KSh 250 per item, and laundry baskets KSh 350. Dry cleaning and some custom work need a quote. Staff must confirm final prices and collection availability.'),
  ('Pickup and delivery', 'Pickup', 'Customers can request pickup and delivery around Karatina University, Karatina town and nearby estates. Staff confirm the time, service and final quote. Do not promise a pickup slot before staff confirms it.'),
  ('Turnaround and payment', 'FAQ', 'Standard turnaround is usually 48 hours; selected same-day service may be available for early bookings. Sparkle accepts M-Pesa, card and cash on delivery. Staff confirm payment details and timing.')
) as seed(title, category, content)
where not exists (select 1 from public.sparkle_ai_knowledge existing where lower(existing.title) = lower(seed.title));

create or replace function public.sparkle_ai_staff_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = auth.uid() and role in ('staff','admin'));
$$;
revoke all on function public.sparkle_ai_staff_user() from public, anon;
grant execute on function public.sparkle_ai_staff_user() to authenticated;

alter table public.sparkle_ai_conversations enable row level security;
alter table public.sparkle_ai_messages enable row level security;
alter table public.sparkle_ai_knowledge enable row level security;
alter table public.sparkle_ai_booking_requests enable row level security;

drop policy if exists "Sparkle AI staff can manage conversations" on public.sparkle_ai_conversations;
create policy "Sparkle AI staff can manage conversations" on public.sparkle_ai_conversations for all to authenticated
  using (public.sparkle_ai_staff_user()) with check (public.sparkle_ai_staff_user());
drop policy if exists "Sparkle AI staff can manage messages" on public.sparkle_ai_messages;
create policy "Sparkle AI staff can manage messages" on public.sparkle_ai_messages for all to authenticated
  using (public.sparkle_ai_staff_user()) with check (public.sparkle_ai_staff_user());
drop policy if exists "Sparkle AI staff can manage knowledge" on public.sparkle_ai_knowledge;
create policy "Sparkle AI staff can manage knowledge" on public.sparkle_ai_knowledge for all to authenticated
  using (public.sparkle_ai_staff_user()) with check (public.sparkle_ai_staff_user());
drop policy if exists "Sparkle AI staff can manage booking requests" on public.sparkle_ai_booking_requests;
create policy "Sparkle AI staff can manage booking requests" on public.sparkle_ai_booking_requests for all to authenticated
  using (public.sparkle_ai_staff_user()) with check (public.sparkle_ai_staff_user());

grant select, insert, update, delete on public.sparkle_ai_conversations to authenticated;
grant select, insert, update, delete on public.sparkle_ai_messages to authenticated;
grant select, insert, update, delete on public.sparkle_ai_knowledge to authenticated;
grant select, insert, update, delete on public.sparkle_ai_booking_requests to authenticated;
notify pgrst, 'reload schema';
