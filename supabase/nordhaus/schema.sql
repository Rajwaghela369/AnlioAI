drop table if exists public.appointments cascade;
drop table if exists public.tickets cascade;
drop table if exists public.shipments cascade;
drop table if exists public.order_items cascade;
drop table if exists public.orders cascade;
drop table if exists public.policies cascade;
drop table if exists public.staff cascade;
drop table if exists public.products cascade;
drop table if exists public.customers cascade;

create table public.customers (
  id bigint generated always as identity primary key,
  customer_code text not null unique check (customer_code ~ '^C-[0-9]{4}$'),
  first_name text not null,
  last_name text not null,
  email text not null,
  phone text,
  city text not null,
  country text not null default 'DE',
  preferred_language text not null default 'de' check (preferred_language in ('de', 'en')),
  marketing_opt_in boolean not null default false,
  created_at timestamptz not null
);

create table public.products (
  id bigint generated always as identity primary key,
  sku text not null unique,
  name text not null,
  category text not null,
  price_eur numeric(10, 2) not null check (price_eur >= 0),
  warranty_months integer not null check (warranty_months >= 0),
  active boolean not null default true
);

create table public.orders (
  id bigint generated always as identity primary key,
  order_number text not null unique check (order_number ~ '^NH-[0-9]{5}$'),
  customer_id bigint not null references public.customers(id),
  status text not null check (status in ('placed', 'paid', 'shipped', 'delivered', 'cancelled', 'returned')),
  total_eur numeric(10, 2) not null check (total_eur >= 0),
  placed_at timestamptz not null
);

create table public.order_items (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders(id) on delete cascade,
  product_id bigint not null references public.products(id),
  quantity integer not null check (quantity > 0),
  unit_price_eur numeric(10, 2) not null check (unit_price_eur >= 0),
  unique (order_id, product_id)
);

create table public.shipments (
  id bigint generated always as identity primary key,
  order_id bigint not null unique references public.orders(id) on delete cascade,
  carrier text not null check (carrier in ('DHL', 'DPD', 'Hermes')),
  tracking_number text not null,
  status text not null check (status in ('in_transit', 'delivered', 'lost', 'returned')),
  shipped_at timestamptz not null,
  delivered_at timestamptz,
  check (delivered_at is null or delivered_at >= shipped_at)
);

create table public.policies (
  id bigint generated always as identity primary key,
  code text not null,
  version integer not null check (version > 0),
  title text not null,
  body text not null,
  effective_from date not null,
  effective_to date,
  unique (code, version),
  check (effective_to is null or effective_to >= effective_from)
);

create table public.staff (
  id bigint generated always as identity primary key,
  name text not null,
  email text not null unique,
  role text not null check (role in ('support_agent', 'team_lead', 'warehouse', 'finance')),
  active boolean not null default true
);

create table public.tickets (
  id bigint generated always as identity primary key,
  ticket_number text not null unique check (ticket_number ~ '^T-[0-9]{4}$'),
  customer_id bigint not null references public.customers(id),
  order_id bigint references public.orders(id),
  product_id bigint references public.products(id),
  channel text not null check (channel in ('email', 'chat', 'phone')),
  category text not null check (category in ('damage', 'delivery', 'return', 'warranty', 'question', 'other')),
  subject text not null,
  description text not null,
  status text not null check (status in ('open', 'waiting', 'resolved', 'closed')),
  assigned_staff_id bigint references public.staff(id),
  created_at timestamptz not null,
  resolved_at timestamptz,
  resolution text,
  check (resolved_at is null or resolved_at >= created_at)
);

create table public.appointments (
  id bigint generated always as identity primary key,
  customer_id bigint not null references public.customers(id),
  staff_id bigint not null references public.staff(id),
  kind text not null check (kind in ('repair_dropoff', 'video_consultation', 'pickup')),
  starts_at timestamptz not null,
  status text not null check (status in ('booked', 'done', 'cancelled', 'no_show'))
);

comment on table public.customers is 'NordHaus customer accounts and contact preferences.';
comment on table public.products is 'NordHaus electronics catalogue and prices.';
comment on table public.orders is 'NordHaus customer orders and their current status.';
comment on table public.order_items is 'Products and quantities belonging to each order.';
comment on table public.shipments is 'Carrier tracking and delivery state for orders.';
comment on table public.policies is 'Versioned customer-facing NordHaus policies.';
comment on table public.staff is 'NordHaus staff members and operational roles.';
comment on table public.tickets is 'Customer support questions and reported problems.';
comment on table public.appointments is 'Scheduled customer visits and consultations.';

-- Keep demo data off Supabase's public REST API; agents read via anlio_readonly.
revoke all on all tables in schema public from anon, authenticated;
