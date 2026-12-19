-- Be Smart: схема бази даних Supabase (Postgres). Виконайте в SQL Editor один раз.
-- Усі записи робить ТІЛЬКИ Edge Function (service_role). Браузер (anon) лише читає розклад і схвалені відгуки.

create extension if not exists pgcrypto;

create table if not exists lessons (
  id uuid primary key default gen_random_uuid(),
  starts_at timestamptz not null,
  duration_min int not null default 60 check (duration_min > 0),
  format text not null check (format in ('online','offline')),
  kind text not null check (kind in ('group','individual')),
  audience text not null check (audience in ('kids','teens','adults')),
  level text,
  teacher_id text not null,            -- відповідає id у src/js/data.js (t1, t2, ...)
  center_id text not null default 'vinnytsia-1',
  capacity int not null check (capacity > 0),
  is_active boolean not null default true
);
create index if not exists lessons_starts_idx on lessons (starts_at);

create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,     -- захист від подвійного надсилання
  code text not null unique,
  lesson_id uuid not null references lessons(id),
  name text not null, phone text not null, audience text not null,
  contact_method text not null, email text, guardian_name text,
  lang text, status text not null default 'new' check (status in ('new','confirmed','cancelled')),
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists bookings_lesson_idx on bookings (lesson_id) where status <> 'cancelled';

create table if not exists inquiries (  -- запити без вільного часу та питання з форми
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  kind text not null check (kind in ('request','message')),
  name text not null, phone text, email text, contact text, audience text,
  contact_method text, guardian_name text, preferred_time text, message text,
  center_id text, format text, teacher_id text, lang text,
  consent_at timestamptz not null default now(), created_at timestamptz not null default now()
);

create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  rating int not null check (rating between 1 and 5),
  display_name text not null check (char_length(display_name) <= 60),
  text text not null check (char_length(text) <= 1000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);

alter table lessons enable row level security;
alter table bookings enable row level security;
alter table inquiries enable row level security;
alter table reviews enable row level security;
-- Політик для anon/authenticated немає => прямий доступ до таблиць закритий.

-- Публічне читання розкладу: лише майбутні активні заняття + кількість зайнятих місць.
create or replace function public.get_schedule()
returns table(id uuid, starts_at timestamptz, duration_min int, format text, kind text, audience text, level text,
              teacher_id text, center_id text, capacity int, booked int)
language sql stable security definer set search_path = public as $$
  select l.id, l.starts_at, l.duration_min, l.format, l.kind, l.audience, l.level, l.teacher_id, l.center_id, l.capacity,
         (select count(*)::int from bookings b where b.lesson_id = l.id and b.status <> 'cancelled')
  from lessons l where l.is_active and l.starts_at > now() order by l.starts_at limit 500;
$$;

-- Публічні відгуки: лише схвалені, без request_id.
create or replace function public.get_public_reviews()
returns table(rating int, display_name text, text text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.rating, r.display_name, r.text, r.created_at from reviews r where r.status = 'approved' order by r.created_at desc limit 100;
$$;

-- АТОМАРНЕ бронювання: рядок заняття блокується (FOR UPDATE), місця рахуються всередині транзакції.
create or replace function public.book_lesson(
  p_request_id uuid, p_lesson_id uuid, p_name text, p_phone text, p_audience text, p_method text,
  p_email text, p_guardian text, p_lang text)
returns table(out_code text, out_lesson_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare l lessons%rowtype; taken int; v_code text; v_prev bookings%rowtype;
begin
  select * into v_prev from bookings where request_id = p_request_id;
  if found then return query select v_prev.code, (select starts_at from lessons where id = v_prev.lesson_id); return; end if;
  select * into l from lessons where id = p_lesson_id and is_active for update;
  if not found then raise exception 'notfound'; end if;
  if l.starts_at <= now() then raise exception 'past'; end if;
  select count(*) into taken from bookings b where b.lesson_id = l.id and b.status <> 'cancelled';
  if taken >= l.capacity then raise exception 'full'; end if;
  v_code := upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 6));
  insert into bookings(request_id, code, lesson_id, name, phone, audience, contact_method, email, guardian_name, lang)
  values (p_request_id, v_code, l.id, p_name, p_phone, p_audience, p_method, nullif(p_email,''), nullif(p_guardian,''), p_lang);
  return query select v_code, l.starts_at;
end $$;

create or replace function public.cancel_booking(p_code text, p_phone text, p_hours int)
returns void language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; l lessons%rowtype;
begin
  select * into b from bookings where code = upper(p_code) and phone = p_phone and status <> 'cancelled' for update;
  if not found then raise exception 'notfound'; end if;
  select * into l from lessons where id = b.lesson_id for update;
  if l.starts_at - make_interval(hours => p_hours) <= now() then raise exception 'late'; end if;
  update bookings set status = 'cancelled' where id = b.id;
end $$;

-- Права: читання — anon; запис — тільки service_role (Edge Function).
revoke all on function public.get_schedule(), public.get_public_reviews(),
  public.book_lesson(uuid,uuid,text,text,text,text,text,text,text), public.cancel_booking(text,text,int) from public;
grant execute on function public.get_schedule(), public.get_public_reviews() to anon, authenticated;
grant execute on function public.book_lesson(uuid,uuid,text,text,text,text,text,text,text), public.cancel_booking(text,text,int) to service_role;

-- Модерація відгуків: Table Editor → reviews → змініть status з 'pending' на 'approved'.
-- Приклад заняття (видаліть/замініть реальними):
-- insert into lessons(starts_at,duration_min,format,kind,audience,level,teacher_id,capacity)
-- values (now() + interval '2 days', 60, 'offline','group','kids','A1','t1',8);
