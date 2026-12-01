create extension if not exists pgcrypto;

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('1v1', '2v2', '3v3', '5v5', 'tournament')),
  duration integer not null check (duration in (60, 120)),
  status text not null default 'waiting' check (status in ('waiting', 'playing', 'finished')),
  race_text text,
  started_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.room_players (
  room_id uuid not null references public.rooms(id) on delete cascade,
  id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  avatar text not null default '🦊',
  team smallint not null default 1 check (team in (1, 2)),
  ready boolean not null default false,
  wpm integer not null default 0,
  accuracy integer not null default 100,
  mistakes integer not null default 0,
  finished boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (room_id, id)
);

create table if not exists public.game_results (
  id uuid primary key default gen_random_uuid(),
  room_id uuid references public.rooms(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  display_name text not null,
  avatar text not null default '🦊',
  wpm integer not null check (wpm >= 0),
  accuracy integer not null check (accuracy between 0 and 100),
  mistakes integer not null default 0,
  mode text not null,
  created_at timestamptz not null default now()
);

create index if not exists room_players_room_id_idx on public.room_players(room_id);
create index if not exists game_results_wpm_idx on public.game_results(wpm desc);
create index if not exists game_results_user_created_idx on public.game_results(user_id, created_at desc);

alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.game_results enable row level security;

create or replace function public.is_room_member(p_room_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.room_players
    where room_id = p_room_id and id = p_user_id
  );
$$;

create or replace function public.is_room_host(p_room_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.rooms
    where id = p_room_id and host_id = p_user_id
  );
$$;

revoke all on function public.is_room_member(uuid, uuid) from public;
revoke all on function public.is_room_host(uuid, uuid) from public;
grant execute on function public.is_room_member(uuid, uuid) to authenticated;
grant execute on function public.is_room_host(uuid, uuid) to authenticated;

drop policy if exists "Room members can view their room" on public.rooms;
create policy "Room members can view their room" on public.rooms
  for select to authenticated
  using (host_id = auth.uid() or public.is_room_member(id, auth.uid()));

drop policy if exists "Authenticated users can create rooms" on public.rooms;
create policy "Authenticated users can create rooms" on public.rooms
  for insert to authenticated
  with check (host_id = auth.uid());

drop policy if exists "Hosts can update their rooms" on public.rooms;
create policy "Hosts can update their rooms" on public.rooms
  for update to authenticated
  using (host_id = auth.uid())
  with check (host_id = auth.uid());

drop policy if exists "Room members can view the roster" on public.room_players;
create policy "Room members can view the roster" on public.room_players
  for select to authenticated
  using (public.is_room_member(room_id, auth.uid()));

drop policy if exists "Room host can add their own player row" on public.room_players;
create policy "Room host can add their own player row" on public.room_players
  for insert to authenticated
  with check (
    id = auth.uid()
    and public.is_room_host(room_id, auth.uid())
  );

drop policy if exists "Players can update their own room row" on public.room_players;
create policy "Players can update their own room row" on public.room_players
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists "Players can leave and hosts can remove players" on public.room_players;
create policy "Players can leave and hosts can remove players" on public.room_players
  for delete to authenticated
  using (
    id = auth.uid()
    or public.is_room_host(room_id, auth.uid())
  );

drop policy if exists "Leaderboard results are public" on public.game_results;
create policy "Leaderboard results are public" on public.game_results
  for select to anon, authenticated
  using (true);

drop policy if exists "Players can submit their own results" on public.game_results;
create policy "Players can submit their own results" on public.game_results
  for insert to authenticated
  with check (user_id = auth.uid());

create or replace function public.join_room(p_code text, p_team smallint)
returns public.rooms
language plpgsql
security definer
set search_path = public
as $$
declare
  found_room public.rooms;
  room_capacity integer;
  team_capacity integer;
  current_count integer;
  team_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in to join a room.';
  end if;
  if p_team not in (1, 2) then
    raise exception 'Choose Team 1 or Team 2.';
  end if;

  select * into found_room
  from public.rooms
  where upper(code) = upper(trim(p_code))
  for update;

  if not found then
    raise exception 'Room code not found.';
  end if;
  if found_room.status <> 'waiting' then
    raise exception 'This room has already started.';
  end if;

  room_capacity := case found_room.mode when '1v1' then 2 when '2v2' then 4 when '3v3' then 6 else 10 end;
  team_capacity := room_capacity / 2;

  if exists (select 1 from public.room_players p where p.room_id = found_room.id and p.id = auth.uid()) then
    perform public.switch_room_team(found_room.id, p_team);
    return found_room;
  end if;

  select count(*) into current_count from public.room_players where room_id = found_room.id;
  select count(*) into team_count from public.room_players where room_id = found_room.id and team = p_team;
  if current_count >= room_capacity then
    raise exception 'This room is full.';
  end if;
  if team_count >= team_capacity then
    raise exception 'That team is full. Choose the other team.';
  end if;

  insert into public.room_players(room_id, id, display_name, avatar, team)
  values (
    found_room.id,
    auth.uid(),
    coalesce(nullif(auth.jwt() -> 'user_metadata' ->> 'display_name', ''), split_part(auth.jwt() ->> 'email', '@', 1), 'Arena player'),
    coalesce(nullif(auth.jwt() -> 'user_metadata' ->> 'avatar', ''), '🦊'),
    p_team
  );
  return found_room;
end;
$$;

revoke all on function public.join_room(text, smallint) from public;
grant execute on function public.join_room(text, smallint) to authenticated;

grant select, insert, update, delete on public.rooms to authenticated;
grant select, insert, delete on public.room_players to authenticated;
revoke update on public.room_players from authenticated;
grant update (ready, wpm, accuracy, mistakes, finished) on public.room_players to authenticated;
grant select, insert on public.game_results to authenticated;
grant select on public.game_results to anon;

create or replace function public.switch_room_team(p_room_id uuid, p_team smallint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  room_row public.rooms;
  team_capacity integer;
  target_count integer;
begin
  if auth.uid() is null or p_team not in (1, 2) then
    raise exception 'Sign in and choose Team 1 or Team 2.';
  end if;

  select * into room_row from public.rooms where id = p_room_id for update;
  if not found or room_row.status <> 'waiting' then
    raise exception 'This room is no longer accepting team changes.';
  end if;
  if not exists (select 1 from public.room_players where room_id = p_room_id and id = auth.uid()) then
    raise exception 'Join the room before choosing a team.';
  end if;

  team_capacity := case room_row.mode when '1v1' then 1 when '2v2' then 2 when '3v3' then 3 else 5 end;
  select count(*) into target_count
  from public.room_players
  where room_id = p_room_id and team = p_team and id <> auth.uid();
  if target_count >= team_capacity then
    raise exception 'That team is full. Choose the other team.';
  end if;

  update public.room_players set team = p_team where room_id = p_room_id and id = auth.uid();
end;
$$;

revoke all on function public.switch_room_team(uuid, smallint) from public;
grant execute on function public.switch_room_team(uuid, smallint) to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.rooms;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.room_players;
exception when duplicate_object then null;
end $$;
