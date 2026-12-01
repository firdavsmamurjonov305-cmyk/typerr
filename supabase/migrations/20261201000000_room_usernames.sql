do $$
declare
  duplicate record;
  candidate_name text;
begin
  for duplicate in
    select room_id, id, display_name
    from (
      select
        room_id,
        id,
        display_name,
        created_at,
        row_number() over (
          partition by room_id, lower(btrim(display_name))
          order by created_at, id
        ) as duplicate_rank
      from public.room_players
    ) ranked
    where duplicate_rank > 1
    order by room_id, created_at, id
  loop
    candidate_name := btrim(duplicate.display_name) || ' (' || duplicate.id::text || ')';
    while exists (
      select 1
      from public.room_players
      where room_id = duplicate.room_id
        and id <> duplicate.id
        and lower(btrim(display_name)) = lower(btrim(candidate_name))
    ) loop
      candidate_name := candidate_name || ' [' || duplicate.id::text || ']';
    end loop;

    update public.room_players
    set display_name = candidate_name
    where room_id = duplicate.room_id and id = duplicate.id;
  end loop;
end;
$$;

create unique index if not exists room_players_room_display_name_uidx
  on public.room_players (room_id, lower(btrim(display_name)));

drop function if exists public.join_room(text, smallint);

create or replace function public.join_room(p_code text, p_team smallint, p_display_name text)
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
  cleaned_display_name text := btrim(p_display_name);
begin
  if auth.uid() is null then
    raise exception 'Sign in to join a room.';
  end if;
  if p_team not in (1, 2) then
    raise exception 'Choose Team 1 or Team 2.';
  end if;
  if cleaned_display_name is null or cleaned_display_name = '' or char_length(cleaned_display_name) > 24 then
    raise exception 'Enter a username with at most 24 characters.';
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

  if exists (
    select 1
    from public.room_players p
    where p.room_id = found_room.id
      and lower(btrim(p.display_name)) = lower(cleaned_display_name)
  ) then
    raise exception 'That username is already taken in this room.';
  end if;

  select count(*) into current_count from public.room_players where room_id = found_room.id;
  select count(*) into team_count from public.room_players where room_id = found_room.id and team = p_team;
  if current_count >= room_capacity then
    raise exception 'This room is full.';
  end if;
  if team_count >= team_capacity then
    raise exception 'That team is full. Choose the other team.';
  end if;

  begin
    insert into public.room_players(room_id, id, display_name, avatar, team)
    values (
      found_room.id,
      auth.uid(),
      cleaned_display_name,
      coalesce(nullif(auth.jwt() -> 'user_metadata' ->> 'avatar', ''), '🦊'),
      p_team
    );
  exception when unique_violation then
    raise exception 'That username is already taken in this room.';
  end;
  return found_room;
end;
$$;

revoke all on function public.join_room(text, smallint, text) from public;
grant execute on function public.join_room(text, smallint, text) to authenticated;
