-- ==============================================================================
-- SMART QUEUE MANAGEMENT - PRODUCTION SCHEMA
-- ==============================================================================

-- Enable UUID extension
create extension if not exists "uuid-ossp";

-- ==============================================================================
-- 1. PROFILES TABLE (Replaces admins/customers tables to avoid duplication)
-- ==============================================================================
-- We only store the role here. Email is securely kept in auth.users by Supabase.
drop table if exists public.admins cascade;
drop table if exists public.customers cascade;
drop table if exists public.users cascade;
drop table if exists public.profiles cascade;

create table public.profiles (
  id uuid references auth.users on delete cascade primary key,
  role text not null check (role in ('admin', 'customer')) default 'customer',
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Secure Helper Function to check if current user is an admin
-- This makes our RLS policies below much cleaner and faster!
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
-- 2. AUTHENTICATION TRIGGER (Secure User Creation)
-- ==============================================================================
-- This trigger fires automatically when a user signs up.
-- SECURITY: We completely ignore frontend metadata. Everyone is forced to be a customer.
-- To make someone an admin, you must manually change their role in the database.
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, role)
  values (new.id, 'customer');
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
  estimated_wait_time_minutes integer default 5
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
-- 4. QUEUE ITEMS TABLE
-- ==============================================================================
-- Drop the table and recreate it to apply the new user_id column properly
drop table if exists public.queue_items cascade;

create table public.queue_items (
  id uuid default uuid_generate_v4() primary key,
  service_id uuid references public.services(id) on delete cascade not null,
  token_number text not null,
  status text not null check (status in ('waiting', 'serving', 'completed', 'skipped')) default 'waiting',
  estimated_wait_time integer not null,
  position integer not null default 0,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  served_at timestamp with time zone,
  completed_at timestamp with time zone
);

-- (Removed unique index since we are no longer using customer accounts)

-- Enable RLS
alter table public.queue_items enable row level security;

-- Queue Items Policies
-- READ: Everyone can read (required so customers can see how many people are ahead of them)
create policy "Queue items viewable by everyone" on public.queue_items
  for select using (true);

-- INSERT: Customers (unauthenticated) can insert a ticket for themselves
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
-- Make sure Realtime is enabled so the frontend updates instantly!
drop publication if exists supabase_realtime;
create publication supabase_realtime;
alter publication supabase_realtime add table public.queue_items;
alter publication supabase_realtime add table public.services;
