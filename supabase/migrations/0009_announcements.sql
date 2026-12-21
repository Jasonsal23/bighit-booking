-- Shop announcements sent by barbers from the Big Hit iOS app (3.0).
--
-- app_devices: every phone that allowed notifications, whether or not the
-- person has a customer account (the 3.0 app books through Squire, so most
-- customers never sign in). One row per Expo push token.
--
-- announcements: history of what was sent, by whom, and to how many devices.
-- The latest one also feeds the in-app announcement banner.
--
-- Both tables are only touched by Next.js API routes using the service-role
-- key, so RLS is enabled with no policies (no direct client access).

create table app_devices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  push_token text not null unique,
  platform text check (platform in ('ios', 'android')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index app_devices_shop_id_idx on app_devices (shop_id);

create table announcements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  barber_id uuid references barbers(id) on delete set null,
  title text not null,
  body text not null,
  recipient_count int not null default 0,
  created_at timestamptz not null default now()
);

create index announcements_shop_created_idx on announcements (shop_id, created_at desc);

alter table app_devices enable row level security;
alter table announcements enable row level security;
