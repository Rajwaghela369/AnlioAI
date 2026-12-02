drop table if exists public.faq cascade;
drop table if exists public.visa_cases cascade;
drop table if exists public.documents cascade;
drop table if exists public.applications cascade;
drop table if exists public.students cascade;
drop table if exists public.counsellors cascade;
drop table if exists public.packages cascade;

create table public.packages (
  id bigint generated always as identity primary key,
  code text not null unique check (code in ('BASIC', 'PLUS', 'PREMIUM')),
  name text not null,
  price_eur numeric(10, 2) not null check (price_eur >= 0),
  includes text not null,
  sessions_included integer not null check (sessions_included >= 0)
);

create table public.counsellors (
  id bigint generated always as identity primary key,
  name text not null,
  email text not null unique,
  speciality text not null check (speciality in ('uk', 'europe', 'canada', 'australia')),
  active boolean not null default true
);

create table public.students (
  id bigint generated always as identity primary key,
  student_code text not null unique check (student_code ~ '^S-[0-9]{4}$'),
  first_name text not null,
  last_name text not null,
  email text not null,
  phone text,
  nationality text not null,
  date_of_birth date not null,
  passport_number text not null,
  target_country text not null,
  intake text not null check (intake ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  package_id bigint not null references public.packages(id),
  counsellor_id bigint not null references public.counsellors(id),
  created_at timestamptz not null
);

create table public.applications (
  id bigint generated always as identity primary key,
  application_code text not null unique check (application_code ~ '^A-[0-9]{4}$'),
  student_id bigint not null references public.students(id),
  university text not null,
  program text not null,
  degree text not null check (degree in ('bachelor', 'master')),
  country text not null,
  status text not null check (status in ('draft', 'submitted', 'offer', 'conditional_offer', 'rejected', 'enrolled')),
  submitted_at timestamptz,
  decision_at timestamptz,
  notes text,
  check (submitted_at is null or submitted_at <= coalesce(decision_at, '9999-12-31T23:59:59Z'::timestamptz)),
  check (decision_at is null or decision_at >= submitted_at)
);

create table public.documents (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id),
  kind text not null check (kind in ('transcript', 'passport_copy', 'language_certificate', 'motivation_letter', 'reference_letter')),
  status text not null check (status in ('missing', 'received', 'verified', 'rejected')),
  updated_at timestamptz not null,
  unique (student_id, kind)
);

create table public.visa_cases (
  id bigint generated always as identity primary key,
  student_id bigint not null references public.students(id),
  country text not null,
  status text not null check (status in ('not_started', 'preparing', 'submitted', 'approved', 'refused')),
  appointment_at timestamptz,
  updated_at timestamptz not null,
  unique (student_id)
);

create table public.faq (
  id bigint generated always as identity primary key,
  question text not null,
  answer text not null,
  topic text not null check (topic in ('applications', 'visa', 'costs', 'documents', 'scholarships')),
  updated_at timestamptz not null
);

comment on table public.packages is 'Horizon Study Abroad service packages and prices.';
comment on table public.counsellors is 'Horizon Study Abroad counsellors and specialities.';
comment on table public.students is 'Horizon Study Abroad student records and application assignments.';
comment on table public.applications is 'University applications managed by Horizon Study Abroad.';
comment on table public.documents is 'Student documents and their verification status.';
comment on table public.visa_cases is 'Student visa preparation cases and appointments.';
comment on table public.faq is 'Horizon Study Abroad frequently asked questions.';

revoke all on all tables in schema public from anon, authenticated;
