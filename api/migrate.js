import { timingSafeEqual } from "node:crypto";
import { getPool } from "./_db.js";

const MIGRATION_KEY = process.env.BSS_MIGRATION_KEY;

const statements = [
  `create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    full_name text not null default '',
    phone text not null default '',
    email text not null default '',
    address text not null default '',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.requests (
    id uuid primary key default gen_random_uuid(),
    display_id text not null unique,
    customer_id uuid references auth.users(id) on delete set null,
    customer_name text not null,
    phone text not null,
    email text not null default '',
    service text not null,
    address text not null default '',
    details text not null default '',
    status text not null default 'new' check (status in ('new','in_progress','waiting','done','rejected')),
    source text not null default 'web',
    telegram_user_id text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists public.request_photos (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null references public.requests(id) on delete cascade,
    storage_path text not null,
    content_type text not null default 'image/jpeg',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists requests_created_at_idx on public.requests (created_at desc)`,
  `create index if not exists requests_customer_created_idx on public.requests (customer_id, created_at desc)`,
  `create index if not exists requests_status_created_idx on public.requests (status, created_at desc)`,
  `create index if not exists request_photos_request_idx on public.request_photos (request_id)`,
  `create or replace function public.set_updated_at() returns trigger language plpgsql as $$
    begin new.updated_at = now(); return new; end;
  $$`,
  `drop trigger if exists profiles_set_updated_at on public.profiles`,
  `create trigger profiles_set_updated_at before update on public.profiles for each row execute function public.set_updated_at()`,
  `drop trigger if exists requests_set_updated_at on public.requests`,
  `create trigger requests_set_updated_at before update on public.requests for each row execute function public.set_updated_at()`,
  `create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
    begin
      insert into public.profiles (id, full_name, phone, email)
      values (
        new.id,
        coalesce(new.raw_user_meta_data->>'full_name', ''),
        coalesce(new.raw_user_meta_data->>'phone', ''),
        coalesce(new.email, '')
      )
      on conflict (id) do update set email = excluded.email;
      return new;
    end;
  $$`,
  `drop trigger if exists on_auth_user_created on auth.users`,
  `create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user()`,
  `alter table public.profiles enable row level security`,
  `alter table public.requests enable row level security`,
  `alter table public.request_photos enable row level security`,
  `drop policy if exists "profiles_select_own" on public.profiles`,
  `create policy "profiles_select_own" on public.profiles for select to authenticated using (auth.uid() = id)`,
  `drop policy if exists "profiles_update_own" on public.profiles`,
  `create policy "profiles_update_own" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id)`,
  `drop policy if exists "requests_select_own" on public.requests`,
  `create policy "requests_select_own" on public.requests for select to authenticated using (auth.uid() = customer_id)`,
  `drop policy if exists "request_photos_select_own" on public.request_photos`,
  `create policy "request_photos_select_own" on public.request_photos for select to authenticated using (exists (select 1 from public.requests r where r.id = request_id and r.customer_id = auth.uid()))`,
  `insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('request-photos', 'request-photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do update set public = false, file_size_limit = 5242880`,
  `create table if not exists public.schema_migrations (
    version text primary key,
    applied_at timestamptz not null default now()
  )`,
  `insert into public.schema_migrations(version) values ('2026-12-26-001') on conflict (version) do nothing`,
];

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ ok: false });
  if (!MIGRATION_KEY) return res.status(503).json({ ok: false, error: "Migration key missing." });
  const supplied = String(req.query?.key || "");
  const a = Buffer.from(supplied);
  const b = Buffer.from(MIGRATION_KEY);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return res.status(404).json({ ok: false });
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("begin");
    for (const statement of statements) await client.query(statement);
    await client.query("commit");
    const result = await client.query(`select table_name from information_schema.tables where table_schema='public' and table_name in ('profiles','requests','request_photos','schema_migrations') order by table_name`);
    return res.status(200).json({ ok: true, tables: result.rows.map(row => row.table_name), migration: "2026-12-26-001" });
  } catch (error) {
    await client.query("rollback").catch(() => {});
    console.error("Supabase migration failed:", error.message);
    return res.status(500).json({ ok: false, error: "Database migration failed.", detail: error.message });
  } finally {
    client.release();
  }
}
