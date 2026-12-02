-- Chạy file này trong Supabase Dashboard → SQL Editor
create table if not exists public.tasks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day          date not null,            -- ngày task đang nằm
  original_day date not null,            -- ngày tạo task (để biết task bị dời)
  project      text not null,
  text         text not null default '',
  done         boolean not null default false,
  position     double precision not null default 0,
  created_at   timestamptz not null default now()
);

create index if not exists tasks_user_day_idx on public.tasks (user_id, day);

alter table public.tasks enable row level security;

-- Chỉ user đã đăng nhập được truy cập (RLS bên dưới giới hạn theo từng user)
grant select, insert, update, delete on public.tasks to authenticated;

drop policy if exists "own tasks" on public.tasks;
create policy "own tasks" on public.tasks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Realtime để đồng bộ giữa các thiết bị
alter publication supabase_realtime add table public.tasks;

-- Đánh dấu task quan trọng kèm ngày giờ
alter table public.tasks add column if not exists important_at timestamptz;

-- Tab: 'work' (công việc theo ngày/project) | 'personal' (việc cá nhân)
alter table public.tasks add column if not exists list text not null default 'work';
