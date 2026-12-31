-- Smart IR Hub schema (Supabase Postgres)
-- An toàn khi chạy trên project đã có sẵn bảng cũ (devices có user_id/device_type, ir_buttons).
-- Không xóa dữ liệu cũ; tự bổ sung cột thiếu và sao chép idempotent ir_buttons -> remote_buttons.

create extension if not exists pgcrypto;

-- 1) Hàm cập nhật updated_at an toàn (cố định search_path)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 2) Bảng quản lý ESP32-S3 IR Hub
create table if not exists public.hubs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  firmware_version text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Bảng tách riêng lưu SHA-256 hash của token thiết bị ESP32 (KHÔNG mở cho anon/authenticated)
create table if not exists public.hub_secrets (
  hub_id uuid primary key references public.hubs(id) on delete cascade,
  token_hash text not null unique,
  rotated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 3) Bảng thiết bị IR (tạo mới nếu chưa có)
create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  hub_id uuid references public.hubs(id) on delete set null,
  client_key text,
  name text not null check (char_length(name) between 1 and 60),
  kind text not null default 'other' check (kind in ('projector', 'tv', 'ac', 'fan', 'other')),
  room text not null default 'Chưa chọn phòng' check (char_length(room) <= 40),
  frame text not null default 'square' check (frame in ('square', 'circle', 'arc')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Nâng cấp bảng devices cũ (nếu đã tồn tại với user_id / device_type)
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'devices' and column_name = 'owner_id'
  ) then
    alter table public.devices add column owner_id uuid references auth.users(id) on delete cascade;
  end if;
  alter table public.devices alter column owner_id set default auth.uid();

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'devices' and column_name = 'user_id'
  ) then
    execute 'update public.devices set owner_id = user_id where owner_id is null and user_id is not null';
    alter table public.devices alter column user_id set default auth.uid();
    alter table public.devices alter column user_id drop not null;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'devices' and column_name = 'hub_id'
  ) then
    alter table public.devices add column hub_id uuid references public.hubs(id) on delete set null;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'devices' and column_name = 'client_key'
  ) then
    alter table public.devices add column client_key text;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'devices' and column_name = 'kind'
  ) then
    alter table public.devices add column kind text default 'other';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'devices' and column_name = 'device_type'
  ) then
    execute $q$
      update public.devices
      set kind = case
        when lower(device_type) in ('projector', 'tv', 'ac', 'fan', 'other') then lower(device_type)
        else 'other'
      end
      where kind is null or kind = ''
    $q$;
    alter table public.devices alter column device_type drop not null;
  end if;
  update public.devices set kind = 'other' where kind is null or kind not in ('projector', 'tv', 'ac', 'fan', 'other');
  alter table public.devices alter column kind set default 'other';
  alter table public.devices alter column kind set not null;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'devices' and column_name = 'room'
  ) then
    alter table public.devices add column room text not null default 'Chưa chọn phòng';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'devices' and column_name = 'frame'
  ) then
    alter table public.devices add column frame text not null default 'square';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'devices' and column_name = 'sort_order'
  ) then
    alter table public.devices add column sort_order integer not null default 0;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'devices' and column_name = 'updated_at'
  ) then
    alter table public.devices add column updated_at timestamptz not null default now();
  end if;

  -- Nếu mọi dòng đều đã có owner_id thì khóa NOT NULL
  if not exists (select 1 from public.devices where owner_id is null) then
    alter table public.devices alter column owner_id set not null;
  end if;
end $$;

create unique index if not exists uq_devices_owner_client_key
  on public.devices(owner_id, client_key)
  where client_key is not null;

-- 4) Bảng nút IR & bố cục trên remote canvas
create table if not exists public.remote_buttons (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  client_key text,
  name text not null check (char_length(name) between 1 and 40),
  icon text not null check (icon in ('power', 'up', 'down', 'left', 'right', 'check', 'home', 'menu', 'back', 'plus', 'minus', 'volume')),
  color text not null default 'slate' check (color in ('slate', 'red', 'blue', 'green', 'amber', 'purple')),
  protocol text not null default 'Mẫu' check (protocol in ('NEC', 'RAW', 'Mẫu')),
  code text not null default '',
  layout_x double precision check (layout_x is null or (layout_x >= 0 and layout_x <= 100)),
  layout_y double precision check (layout_y is null or (layout_y >= 0 and layout_y <= 100)),
  layout_width double precision check (layout_width is null or (layout_width >= 1 and layout_width <= 100)),
  layout_height double precision check (layout_height is null or (layout_height >= 1 and layout_height <= 100)),
  layout_shape text check (layout_shape is null or layout_shape in ('square', 'circle', 'arc')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_remote_buttons_device_client_key
  on public.remote_buttons(device_id, client_key)
  where client_key is not null;

-- Sao chép an toàn dữ liệu từ bảng ir_buttons cũ (nếu có) sang remote_buttons (chạy lặp không trùng)
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'ir_buttons'
  ) then
    insert into public.remote_buttons (
      owner_id, device_id, client_key, name, icon, color, protocol, code, sort_order, created_at
    )
    select
      d.owner_id,
      ib.device_id,
      'legacy:' || ib.id::text,
      left(coalesce(nullif(btrim(ib.name), ''), 'Nút'), 40),
      case
        when ib.icon in ('power', 'up', 'down', 'left', 'right', 'check', 'home', 'menu', 'back', 'plus', 'minus', 'volume') then ib.icon
        else 'power'
      end,
      case
        when ib.color in ('slate', 'red', 'blue', 'green', 'amber', 'purple') then ib.color
        else 'slate'
      end,
      case
        when upper(coalesce(ib.ir_protocol, '')) = 'NEC' then 'NEC'
        when upper(coalesce(ib.ir_protocol, '')) = 'RAW' then 'RAW'
        else 'Mẫu'
      end,
      coalesce(ib.ir_code, ''),
      coalesce(ib.position, 0),
      coalesce(ib.created_at, now())
    from public.ir_buttons ib
    join public.devices d on d.id = ib.device_id
    where d.owner_id is not null
      and not exists (
        select 1 from public.remote_buttons rb
        where rb.device_id = ib.device_id and rb.client_key = 'legacy:' || ib.id::text
      );
  end if;
end $$;

-- 5) Bảng hàng đợi lệnh điều khiển & học lệnh IR
create table if not exists public.ir_commands (
  id uuid primary key default gen_random_uuid(),
  request_id text not null unique check (char_length(request_id) between 1 and 80),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  hub_id uuid not null references public.hubs(id) on delete cascade,
  device_id uuid references public.devices(id) on delete set null,
  button_id uuid references public.remote_buttons(id) on delete set null,
  type text not null check (type in ('ir.send', 'ir.learn', 'hub.status')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'claimed', 'succeeded', 'failed', 'expired')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  claimed_at timestamptz,
  expires_at timestamptz not null,
  completed_at timestamptz,
  result_event jsonb,
  error_message text check (error_message is null or char_length(error_message) <= 200),
  created_at timestamptz not null default now()
);

-- 6) Bảng lịch sử hoạt động thực tế
create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  hub_id uuid references public.hubs(id) on delete set null,
  device_id uuid references public.devices(id) on delete set null,
  command_id uuid references public.ir_commands(id) on delete set null,
  client_key text,
  title text not null check (char_length(title) between 1 and 120),
  detail text not null default '' check (char_length(detail) <= 240),
  status text not null default 'info' check (status in ('info', 'pending', 'succeeded', 'failed', 'expired')),
  created_at timestamptz not null default now()
);

create unique index if not exists uq_activities_owner_client_key
  on public.activities(owner_id, client_key)
  where client_key is not null;

-- Triggers updated_at
drop trigger if exists trg_hubs_updated_at on public.hubs;
create trigger trg_hubs_updated_at before update on public.hubs
  for each row execute function public.set_updated_at();

drop trigger if exists trg_devices_updated_at on public.devices;
create trigger trg_devices_updated_at before update on public.devices
  for each row execute function public.set_updated_at();

drop trigger if exists trg_remote_buttons_updated_at on public.remote_buttons;
create trigger trg_remote_buttons_updated_at before update on public.remote_buttons
  for each row execute function public.set_updated_at();

-- Indexes (khóa ngoại + truy vấn nóng)
create index if not exists idx_hubs_owner on public.hubs(owner_id);
create index if not exists idx_devices_owner_sort on public.devices(owner_id, sort_order, created_at);
create index if not exists idx_devices_hub on public.devices(hub_id);
create index if not exists idx_remote_buttons_device_sort on public.remote_buttons(device_id, sort_order, created_at);
create index if not exists idx_remote_buttons_owner on public.remote_buttons(owner_id);
create index if not exists idx_ir_commands_pending_hub on public.ir_commands(hub_id, created_at asc) where status = 'pending';
create index if not exists idx_ir_commands_owner_created on public.ir_commands(owner_id, created_at desc);
create index if not exists idx_activities_owner_created on public.activities(owner_id, created_at desc);

-- Bật RLS trên tất cả bảng exposed
alter table public.hubs enable row level security;
alter table public.hub_secrets enable row level security;
alter table public.devices enable row level security;
alter table public.remote_buttons enable row level security;
alter table public.ir_commands enable row level security;
alter table public.activities enable row level security;

-- Thu hồi toàn bộ quyền từ anon; chỉ cấp quyền cần thiết cho authenticated / service_role
revoke all on table public.hubs from anon;
revoke all on table public.hub_secrets from anon, authenticated;
revoke all on table public.devices from anon;
revoke all on table public.remote_buttons from anon;
revoke all on table public.ir_commands from anon;
revoke all on table public.activities from anon;

grant select, insert, update, delete on table public.hubs to authenticated;
grant select, insert, update, delete on table public.devices to authenticated;
grant select, insert, update, delete on table public.remote_buttons to authenticated;
grant select, insert on table public.ir_commands to authenticated;
grant select, insert, delete on table public.activities to authenticated;

grant all on table public.hubs to service_role;
grant all on table public.hub_secrets to service_role;
grant all on table public.devices to service_role;
grant all on table public.remote_buttons to service_role;
grant all on table public.ir_commands to service_role;
grant all on table public.activities to service_role;

-- RLS policies: hubs
drop policy if exists "hubs_select_own" on public.hubs;
drop policy if exists "hubs_insert_own" on public.hubs;
drop policy if exists "hubs_update_own" on public.hubs;
drop policy if exists "hubs_delete_own" on public.hubs;

create policy "hubs_select_own" on public.hubs for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "hubs_insert_own" on public.hubs for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy "hubs_update_own" on public.hubs for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "hubs_delete_own" on public.hubs for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- RLS policies: devices
drop policy if exists "devices_select_own" on public.devices;
drop policy if exists "devices_insert_own" on public.devices;
drop policy if exists "devices_update_own" on public.devices;
drop policy if exists "devices_delete_own" on public.devices;

create policy "devices_select_own" on public.devices for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "devices_insert_own" on public.devices for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and (hub_id is null or exists (select 1 from public.hubs h where h.id = hub_id and h.owner_id = (select auth.uid())))
  );
create policy "devices_update_own" on public.devices for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check (
    (select auth.uid()) = owner_id
    and (hub_id is null or exists (select 1 from public.hubs h where h.id = hub_id and h.owner_id = (select auth.uid())))
  );
create policy "devices_delete_own" on public.devices for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- RLS policies: remote_buttons
drop policy if exists "buttons_select_own" on public.remote_buttons;
drop policy if exists "buttons_insert_own" on public.remote_buttons;
drop policy if exists "buttons_update_own" on public.remote_buttons;
drop policy if exists "buttons_delete_own" on public.remote_buttons;

create policy "buttons_select_own" on public.remote_buttons for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "buttons_insert_own" on public.remote_buttons for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.devices d where d.id = device_id and d.owner_id = (select auth.uid()))
  );
create policy "buttons_update_own" on public.remote_buttons for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.devices d where d.id = device_id and d.owner_id = (select auth.uid()))
  );
create policy "buttons_delete_own" on public.remote_buttons for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- RLS policies: ir_commands (client chỉ xem và tạo lệnh; cập nhật trạng thái do server/ESP32 thực hiện)
drop policy if exists "commands_select_own" on public.ir_commands;
drop policy if exists "commands_insert_own" on public.ir_commands;

create policy "commands_select_own" on public.ir_commands for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "commands_insert_own" on public.ir_commands for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and status = 'pending'
    and exists (select 1 from public.hubs h where h.id = hub_id and h.owner_id = (select auth.uid()))
    and (device_id is null or exists (select 1 from public.devices d where d.id = device_id and d.owner_id = (select auth.uid())))
  );

-- RLS policies: activities
drop policy if exists "activities_select_own" on public.activities;
drop policy if exists "activities_insert_own" on public.activities;
drop policy if exists "activities_delete_own" on public.activities;

create policy "activities_select_own" on public.activities for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "activities_insert_own" on public.activities for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy "activities_delete_own" on public.activities for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- 7) RPC nguyên tử cho server (/api/hub/*): hết hạn lệnh cũ + claim đúng 1 lần (chống phát IR lặp)
create or replace function public.claim_next_ir_command(p_hub_id uuid)
returns setof public.ir_commands
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Đánh dấu expired các lệnh đã quá hạn (cả pending lẫn claimed treo quá hạn)
  update public.ir_commands
  set status = 'expired',
      completed_at = now(),
      error_message = coalesce(error_message, 'Lệnh đã hết hạn trước khi hoàn tất.')
  where hub_id = p_hub_id
    and status in ('pending', 'claimed')
    and expires_at <= now();

  -- Cập nhật trạng thái activities tương ứng cho lệnh vừa hết hạn
  update public.activities a
  set status = 'expired',
      detail = case when a.detail = '' then 'Hết hạn' else a.detail || ' · Hết hạn' end
  from public.ir_commands c
  where a.command_id = c.id
    and c.hub_id = p_hub_id
    and c.status = 'expired'
    and a.status = 'pending';

  -- Claim nguyên tử 1 lệnh pending còn hạn lâu nhất (SKIP LOCKED tránh đụng độ đồng thời)
  return query
  with next_cmd as (
    select id
    from public.ir_commands
    where hub_id = p_hub_id
      and status = 'pending'
      and expires_at > now()
    order by created_at asc
    limit 1
    for update skip locked
  )
  update public.ir_commands c
  set status = 'claimed',
      claimed_at = now(),
      attempt_count = c.attempt_count + 1
  from next_cmd
  where c.id = next_cmd.id
  returning c.*;
end;
$$;

revoke all on function public.claim_next_ir_command(uuid) from public, anon, authenticated;
grant execute on function public.claim_next_ir_command(uuid) to service_role;

-- 8) RPC ghi nhận kết quả từ ESP32 (idempotent: không ghi đè nếu lệnh đã hoàn tất)
create or replace function public.complete_ir_command(
  p_hub_id uuid,
  p_command_id uuid,
  p_request_id text,
  p_status text,
  p_result_event jsonb,
  p_error_message text default null
)
returns setof public.ir_commands
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.ir_commands%rowtype;
begin
  if p_status not in ('succeeded', 'failed') then
    raise exception 'Invalid terminal status: %', p_status;
  end if;

  update public.ir_commands
  set status = case when expires_at <= now() and p_status = 'failed' then 'expired' else p_status end,
      completed_at = now(),
      result_event = p_result_event,
      error_message = left(p_error_message, 200)
  where id = p_command_id
    and hub_id = p_hub_id
    and request_id = p_request_id
    and status = 'claimed'
  returning * into v_row;

  if found then
    update public.activities
    set status = v_row.status,
        detail = case
          when v_row.status = 'succeeded' then coalesce(nullif(detail, ''), 'Đã thực thi')
          when v_row.status = 'expired' then 'Hết hạn'
          else coalesce(nullif(v_row.error_message, ''), 'Thực thi thất bại')
        end
    where command_id = v_row.id;

    return next v_row;
    return;
  end if;

  -- Nếu đã hoàn tất trước đó (ACK lặp), trả về bản ghi hiện tại mà không sửa đổi
  return query
  select *
  from public.ir_commands
  where id = p_command_id
    and hub_id = p_hub_id
    and request_id = p_request_id;
end;
$$;

revoke all on function public.complete_ir_command(uuid, uuid, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.complete_ir_command(uuid, uuid, text, text, jsonb, text) to service_role;
