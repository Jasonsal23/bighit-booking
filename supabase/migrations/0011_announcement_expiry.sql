-- Each owner announcement now has its own end time for the in-app banner
-- (Today / 1 day / 3 days / 1 week, chosen when sending), and the owner can
-- end it early. Existing announcements keep the old 7-day behavior.
alter table announcements add column expires_at timestamptz;

update announcements
set expires_at = created_at + interval '7 days'
where expires_at is null;
