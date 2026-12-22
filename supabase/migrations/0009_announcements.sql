-- Push notifications from the Big Hit iOS app (3.0).
--
-- app_devices: every phone that allowed notifications, whether or not the
-- person has a customer account (the 3.0 app books through Squire, so most
-- customers never sign in). One row per Expo push token.
--   last_seen_at     refreshed every time the app is opened
--   reminders_opt_in explicit consent to marketing-style reminders (weekly
--                    "book your next cut" + the come-back nudge). Apple
--                    requires opt-in + an in-app off switch for these.
--   last_nudged_at   when the come-back nudge was last sent, so each absence
--                    gets at most one nudge
--
-- announcements: history of everything broadcast. kind = 'manual' (sent by
-- the owner from the app; also feeds the in-app banner) or 'weekly'
-- (sent by a schedule).
--
-- announcement_schedules: recurring weekly reminders the owner sets up in
-- the app. Sent by /api/cron/announcements.
--
-- All tables are only touched by Next.js API routes using the service-role
-- key, so RLS is enabled with no policies (no direct client access).

create table app_devices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  push_token text not null unique,
  platform text check (platform in ('ios', 'android')),
  reminders_opt_in boolean not null default false,
  last_nudged_at timestamptz,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index app_devices_shop_id_idx on app_devices (shop_id);
create index app_devices_last_seen_idx on app_devices (shop_id, last_seen_at) where reminders_opt_in;

create table announcements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  barber_id uuid references barbers(id) on delete set null,
  kind text not null default 'manual' check (kind in ('manual', 'weekly')),
  title text not null,
  body text not null,
  recipient_count int not null default 0,
  created_at timestamptz not null default now()
);

create index announcements_shop_created_idx on announcements (shop_id, created_at desc);

create table announcement_schedules (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  body text not null,
  weekday smallint not null check (weekday between 0 and 6), -- 0 = Sunday
  hour smallint not null check (hour between 0 and 23),       -- shop local time
  active boolean not null default true,
  last_sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index announcement_schedules_shop_idx on announcement_schedules (shop_id);

alter table app_devices enable row level security;
alter table announcements enable row level security;
alter table announcement_schedules enable row level security;
