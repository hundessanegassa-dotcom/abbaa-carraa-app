-- Community forum and creator-owned Telegram bot registry.
-- All access is mediated by authenticated server APIs; no browser role receives direct table grants.

create table if not exists public.forum_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  access_level text not null default 'public' check (access_level in ('public','member','partner')),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.forum_topics (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.forum_categories(id) on delete restrict,
  author_user_id uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(title) between 8 and 180),
  body text not null check (char_length(body) between 10 and 12000),
  status text not null default 'published' check (status in ('pending','published','hidden','locked')),
  is_pinned boolean not null default false,
  view_count bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists forum_topics_category_created_idx on public.forum_topics(category_id, status, is_pinned desc, created_at desc);

create table if not exists public.forum_posts (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.forum_topics(id) on delete cascade,
  author_user_id uuid not null references auth.users(id) on delete restrict,
  body text not null check (char_length(body) between 1 and 8000),
  status text not null default 'published' check (status in ('pending','published','hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists forum_posts_topic_created_idx on public.forum_posts(topic_id, status, created_at);

create table if not exists public.forum_reactions (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.forum_topics(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reaction text not null default 'like' check (reaction in ('like')),
  created_at timestamptz not null default now(),
  unique(topic_id,user_id,reaction)
);

create table if not exists public.forum_reports (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid references public.forum_topics(id) on delete cascade,
  post_id uuid references public.forum_posts(id) on delete cascade,
  reporter_user_id uuid not null references auth.users(id) on delete restrict,
  reason text not null check (char_length(reason) between 5 and 1000),
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((topic_id is not null)::integer + (post_id is not null)::integer = 1)
);
create index if not exists forum_reports_status_created_idx on public.forum_reports(status,created_at desc);

create table if not exists public.creator_telegram_bots (
  id uuid primary key default gen_random_uuid(),
  creator_user_id uuid not null references auth.users(id) on delete cascade,
  bot_username text not null,
  bot_display_name text,
  token_ciphertext text not null,
  token_iv text not null,
  token_auth_tag text not null,
  webhook_secret text not null,
  status text not null default 'active' check (status in ('active','disabled')),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(creator_user_id),
  unique(bot_username)
);
create index if not exists creator_telegram_bots_status_idx on public.creator_telegram_bots(status);

alter table public.forum_categories enable row level security;
alter table public.forum_topics enable row level security;
alter table public.forum_posts enable row level security;
alter table public.forum_reactions enable row level security;
alter table public.forum_reports enable row level security;
alter table public.creator_telegram_bots enable row level security;

revoke all on public.forum_categories, public.forum_topics, public.forum_posts,
  public.forum_reactions, public.forum_reports, public.creator_telegram_bots
  from anon, authenticated;
grant select, insert, update, delete on public.forum_categories, public.forum_topics,
  public.forum_posts, public.forum_reactions, public.forum_reports,
  public.creator_telegram_bots to service_role;

insert into public.forum_categories(slug,name,description,access_level,sort_order)
values
 ('general','General Discussion','Community-wide questions and conversations.','public',10),
 ('regular-pools','Regular Pools','Questions and discussions about Regular Pools.','public',20),
 ('city-vip','City VIP','City VIP program discussions.','public',30),
 ('merkato-vip','Merkato VIP','Merkato VIP area and tier discussions.','public',40),
 ('independent-shops','Independent Shops','Shop news, products and customer discussions.','public',50),
 ('winners-stories','Winners'' Stories','Winner experiences and verified stories.','public',60),
 ('help-support','Help & Support','Community help and platform support.','public',70),
 ('agents-partners','Agents & Partners','Private collaboration for approved partners.','partner',80)
on conflict(slug) do update set
 name=excluded.name, description=excluded.description,
 access_level=excluded.access_level, sort_order=excluded.sort_order, is_active=true;
