-- Rename the tables introduced by Sparkle AI; the chat now answers from staff-written content.
do $$
begin
  if to_regclass('public.sparkle_ai_conversations') is not null and to_regclass('public.chat_conversations') is null then
    alter table public.sparkle_ai_conversations rename to chat_conversations;
  end if;
  if to_regclass('public.sparkle_ai_messages') is not null and to_regclass('public.chat_messages') is null then
    alter table public.sparkle_ai_messages rename to chat_messages;
  end if;
  if to_regclass('public.sparkle_ai_booking_requests') is not null and to_regclass('public.chat_booking_requests') is null then
    alter table public.sparkle_ai_booking_requests rename to chat_booking_requests;
  end if;
  if to_regclass('public.sparkle_ai_knowledge') is not null and to_regclass('public.knowledge_base') is null then
    alter table public.sparkle_ai_knowledge rename to knowledge_base;
  end if;
  if to_regclass('public.sparkle_ai_rate_limits') is not null and to_regclass('public.chat_rate_limits') is null then
    alter table public.sparkle_ai_rate_limits rename to chat_rate_limits;
  end if;
  if to_regprocedure('public.sparkle_ai_staff_user()') is not null and to_regprocedure('public.chat_staff_user()') is null then
    alter function public.sparkle_ai_staff_user() rename to chat_staff_user;
  end if;
  if to_regprocedure('public.sparkle_ai_allow_request(uuid)') is not null and to_regprocedure('public.chat_allow_request(uuid)') is null then
    alter function public.sparkle_ai_allow_request(uuid) rename to chat_allow_request;
  end if;
end;
$$;

alter index if exists public.sparkle_ai_conversations_updated_idx rename to chat_conversations_updated_idx;
alter index if exists public.sparkle_ai_messages_conversation_idx rename to chat_messages_conversation_idx;
alter index if exists public.sparkle_ai_booking_requests_status_idx rename to chat_booking_requests_status_idx;
alter index if exists public.sparkle_ai_booking_requests_conversation_uidx rename to chat_booking_requests_conversation_uidx;
alter index if exists public.sparkle_ai_knowledge_title_lower_uidx rename to knowledge_base_title_lower_uidx;

create or replace function public.chat_allow_request(p_guest_key uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare current_count integer;
begin
  insert into public.chat_rate_limits(guest_key, window_started_at, request_count)
  values (p_guest_key, now(), 1)
  on conflict (guest_key) do update set
    request_count = case when public.chat_rate_limits.window_started_at < now() - interval '1 minute' then 1 else public.chat_rate_limits.request_count + 1 end,
    window_started_at = case when public.chat_rate_limits.window_started_at < now() - interval '1 minute' then now() else public.chat_rate_limits.window_started_at end
  returning request_count into current_count;
  return current_count <= 12;
end;
$$;
revoke all on function public.chat_allow_request(uuid) from public, anon, authenticated;
grant execute on function public.chat_allow_request(uuid) to service_role;

alter table public.knowledge_base add column if not exists keywords text[] not null default '{}';
update public.knowledge_base set keywords = array['price','prices','cost','wash and fold','laundry basket','light duvet','heavy duvet','mats','carpets','dry cleaning'] where lower(title) = 'services and listed prices' and cardinality(keywords) = 0;
update public.knowledge_base set keywords = array['location','where','address','contact','phone','email','hostel','karatina university','operation house'] where lower(title) = 'location and contact' and cardinality(keywords) = 0;
update public.knowledge_base set keywords = array['pickup','pick up','collection','delivery','collect','service area','hostel'] where lower(title) = 'pickup and delivery' and cardinality(keywords) = 0;
update public.knowledge_base set keywords = array['turnaround','how long','ready','payment','pay','mpesa','m-pesa','cash','card','same day'] where lower(title) = 'turnaround and payment' and cardinality(keywords) = 0;
insert into public.knowledge_base(title, category, content, keywords) values
  ('How pickup requests work', 'Booking', 'Tell us your name, phone number, service, quantity, preferred collection date, and pickup location in the chat. Staff review each request and contact you to confirm the pickup time and final quote. A request is not confirmed until staff approves it.', array['book','booking','pickup request','collection request','how to book','confirm','confirmation']),
  ('Checking an order', 'Orders', 'Sign in with the account used to book and ask for your order status in the chat. Guest customers can ask about a request in the same browser conversation. If an order is not linked to your account, contact staff at 0714 884 592.', array['order status','track','tracking','progress','where is my order','ready','order']),
  ('Contact a staff member', 'Support', 'Call 0714 884 592 or email vundingui844@gmail.com. You can also ask for staff help in the chat. The team serves customers around Karatina University, Karatina town, and nearby estates.', array['staff','human','person','complaint','speak to someone','contact','phone','email','help'])
on conflict ((lower(title))) do nothing;

drop policy if exists "Sparkle AI staff can manage conversations" on public.chat_conversations;
drop policy if exists "Chat staff can manage conversations" on public.chat_conversations;
create policy "Chat staff can manage conversations" on public.chat_conversations for all to authenticated
  using (public.chat_staff_user()) with check (public.chat_staff_user());
drop policy if exists "Sparkle AI staff can manage messages" on public.chat_messages;
drop policy if exists "Chat staff can manage messages" on public.chat_messages;
create policy "Chat staff can manage messages" on public.chat_messages for all to authenticated
  using (public.chat_staff_user()) with check (public.chat_staff_user());
drop policy if exists "Sparkle AI staff can manage knowledge" on public.knowledge_base;
drop policy if exists "Chat staff can manage knowledge" on public.knowledge_base;
create policy "Chat staff can manage knowledge" on public.knowledge_base for all to authenticated
  using (public.chat_staff_user()) with check (public.chat_staff_user());
drop policy if exists "Sparkle AI staff can manage booking requests" on public.chat_booking_requests;
drop policy if exists "Chat staff can manage booking requests" on public.chat_booking_requests;
create policy "Chat staff can manage booking requests" on public.chat_booking_requests for all to authenticated
  using (public.chat_staff_user()) with check (public.chat_staff_user());

notify pgrst, 'reload schema';
