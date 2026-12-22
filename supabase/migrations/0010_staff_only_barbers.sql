-- Lets someone have an admin/owner login (e.g. to send app announcements)
-- without showing up as a barber customers can book. Everyone existing stays
-- bookable.
alter table barbers add column bookable boolean not null default true;
