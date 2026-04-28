-- ==============================================================================
-- SMART QUEUE MANAGEMENT - SIMPLIFIED SCHEMA (Admins Only Auth)
-- ==============================================================================

-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- ==============================================================================
-- 1. PROFILES TABLE (For Admin Authentication Only)
-- ==============================================================================
-- Only authenticated users (admins) have profiles. Customers are anonymous.
drop table if exists public.profiles cascade;

create table public.profiles (
  id uuid references auth.users on delete cascade primary key,
  role text not null check (role in ('admin')) default 'admin',
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Secure Helper Function to check if current user is an admin
create or replace function public.is_admin()
returns boolean as $$
begin
  return exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
end;
$$ language plpgsql security definer;

-- Enable RLS on profiles
alter table public.profiles enable row level security;

-- Users can read their own profile, Admins can read all profiles
create policy "Users can view own profile" on public.profiles
  for select using (auth.uid() = id);

create policy "Admins can view all profiles" on public.profiles
  for select using (public.is_admin());

-- Only admins can update roles
create policy "Admins can update profiles" on public.profiles
  for update using (public.is_admin());

-- ==============================================================================
-- 2. AUTHENTICATION TRIGGER (Admin User Creation)
-- ==============================================================================
-- This trigger fires automatically when a user signs up.
-- SECURITY: Everyone who signs up is forced to be an admin.
-- Note: In production, you might want to restrict signups or manually approve admins.
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, role)
  values (new.id, 'admin');
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ==============================================================================
-- 3. SERVICES TABLE
-- ==============================================================================
create table if not exists public.services (
  id uuid default uuid_generate_v4() primary key,
  name text not null,
  prefix text not null,
  icon text not null,
  color text not null,
  bg_color text not null,
  estimated_wait_time_minutes integer default 5,
  token_counter integer default 0  -- For generating unique token numbers
);

-- Insert some default services
insert into public.services (name, prefix, icon, color, bg_color, estimated_wait_time_minutes) values
  ('Hospital', 'H', 'Heart', 'text-red-500', 'bg-red-500/10', 15),
  ('Bank', 'B', 'Landmark', 'text-blue-500', 'bg-blue-500/10', 8),
  ('Government', 'G', 'Building2', 'text-purple-500', 'bg-purple-500/10', 20)
on conflict do nothing;

alter table public.services enable row level security;

-- Services Policies: Everyone can read, ONLY admins can modify
create policy "Services viewable by everyone" on public.services
  for select using (true);

create policy "Admins can insert services" on public.services
  for insert with check (public.is_admin());

create policy "Admins can update services" on public.services
  for update using (public.is_admin());

create policy "Admins can delete services" on public.services
  for delete using (public.is_admin());

-- ==============================================================================
-- 4. QUEUE ITEMS TABLE (Anonymous Customers)
-- ==============================================================================
drop table if exists public.queue_items cascade;

create table public.queue_items (
  id uuid default uuid_generate_v4() primary key,
  service_id uuid references public.services(id) on delete cascade not null,
  token_number text not null,
  customer_name text,  -- Optional: Customer can provide name
  session_id text not null,  -- For preventing duplicate active tokens per session
  status text not null check (status in ('waiting', 'serving', 'completed', 'skipped')) default 'waiting',
  estimated_wait_time integer not null,
  position integer not null default 0,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  served_at timestamp with time zone,
  completed_at timestamp with time zone
);

-- Index for performance
create index idx_queue_items_service_status on public.queue_items(service_id, status);
create index idx_queue_items_session_status on public.queue_items(session_id, status);

-- Partial unique index to prevent multiple active tokens per session
-- Only one active (waiting or serving) token per session_id
create unique index unique_active_session on public.queue_items(session_id)
where status in ('waiting', 'serving');

-- Function to generate next token number for a service
create or replace function public.generate_token_number(service_uuid uuid)
returns text as $$
declare
  svc record;
  next_num integer;
begin
  -- Get service info and increment counter atomically
  select * into svc from public.services where id = service_uuid for update;
  if not found then
    raise exception 'Service not found';
  end if;

  next_num := svc.token_counter + 1;
  update public.services set token_counter = next_num where id = service_uuid;

  return svc.prefix || '-' || lpad(next_num::text, 3, '0');
end;
$$ language plpgsql security definer;

-- Function to calculate position for new queue item
create or replace function public.calculate_queue_position(service_uuid uuid)
returns integer as $$
begin
  return coalesce(
    (select max(position) + 1
     from public.queue_items
     where service_id = service_uuid and status = 'waiting'),
    1
  );
end;
$$ language plpgsql security definer;

-- Trigger to auto-generate token and position on insert
create or replace function public.handle_queue_item_insert()
returns trigger as $$
begin
  -- Generate token number
  new.token_number := public.generate_token_number(new.service_id);

  -- Calculate position
  new.position := public.calculate_queue_position(new.service_id);

  -- Set estimated wait time from service
  select estimated_wait_time_minutes into new.estimated_wait_time
  from public.services where id = new.service_id;

  return new;
end;
$$ language plpgsql security definer;

create trigger trigger_queue_item_insert
  before insert on public.queue_items
  for each row execute procedure public.handle_queue_item_insert();

-- Enable RLS
alter table public.queue_items enable row level security;

-- Queue Items Policies
-- READ: Everyone can read queue data (customers need to see their position)
create policy "Queue items viewable by everyone" on public.queue_items
  for select using (true);

-- INSERT: Anyone (anonymous customers) can join the queue
create policy "Anyone can insert queue items" on public.queue_items
  for insert with check (true);

-- UPDATE/DELETE: Only Admins can process the queue
create policy "Admins can update queue items" on public.queue_items
  for update using (public.is_admin());

create policy "Admins can delete queue items" on public.queue_items
  for delete using (public.is_admin());

-- ==============================================================================
-- 5. REALTIME SETUP
-- ==============================================================================
-- Enable Realtime for live queue updates
drop publication if exists supabase_realtime;
create publication supabase_realtime;
alter publication supabase_realtime add table public.queue_items;
alter publication supabase_realtime add table public.services;