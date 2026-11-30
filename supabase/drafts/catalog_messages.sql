-- Catalog contact and feedback messages (FR-12 public catalog, NFR-5 personal data).
-- DRAFT, not applied. Move it to supabase/migrations with a pgTAP test before use:
--   * visitors (anon) can send a message only through submit_catalog_message(), never by reading or
--     writing the table directly;
--   * only the Owner can read messages or mark them read (RLS: is_owner()).

create table public.catalog_messages (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('contact', 'feedback')),
  name        text not null check (char_length(name) between 1 and 100),
  mobile      text check (mobile ~ '^09[0-9]{9}$'),
  email       text check (char_length(email) <= 254 and email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  message     text not null check (char_length(message) between 1 and 2000),
  consent_at  timestamptz not null,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  -- A reply needs a way to reach the visitor.
  constraint catalog_messages_reply_channel check (mobile is not null or email is not null)
);

alter table public.catalog_messages enable row level security;

create policy "Owner reads catalog messages" on public.catalog_messages
  for select to authenticated using (public.is_owner());

create policy "Owner marks catalog messages read" on public.catalog_messages
  for update to authenticated using (public.is_owner()) with check (public.is_owner());

-- Start from nothing, then grant only what each role needs.
revoke all on public.catalog_messages from public, anon, authenticated;
grant select on public.catalog_messages to authenticated;
grant update (read_at) on public.catalog_messages to authenticated;

-- The only way in for a visitor. Callers pass the mobile number already in 09XXXXXXXXX form.
-- A plain global cap (50 messages an hour) limits spam; change the number here if it is too low.
create function public.submit_catalog_message(
  p_kind text,
  p_name text,
  p_mobile text,
  p_email text,
  p_message text,
  p_consent boolean
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_consent is not true then
    raise exception 'Agree to the privacy notice before sending a message.' using errcode = '23514';
  end if;

  if (select count(*) from public.catalog_messages where created_at > now() - interval '1 hour') >= 50 then
    raise exception 'Too many messages right now. Please try again later.' using errcode = '53400';
  end if;

  insert into public.catalog_messages (kind, name, mobile, email, message, consent_at)
  values (
    p_kind,
    btrim(p_name),
    nullif(btrim(p_mobile), ''),
    nullif(lower(btrim(p_email)), ''),
    btrim(p_message),
    now()
  );
end;
$$;

revoke all on function public.submit_catalog_message(text, text, text, text, text, boolean) from public;
grant execute on function public.submit_catalog_message(text, text, text, text, text, boolean) to anon, authenticated;

comment on function public.submit_catalog_message(text, text, text, text, text, boolean) is
  'Public contact or feedback message from the Catalog. Stores the visitor details only with consent.';
