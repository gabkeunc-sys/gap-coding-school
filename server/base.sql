CREATE ROLE authenticated NOLOGIN;
CREATE ROLE anon NOLOGIN;
CREATE ROLE service_role NOLOGIN;
GRANT authenticated TO CURRENT_USER;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('gap.user_id',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, storage TO authenticated;
CREATE TABLE auth.users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL,
 encrypted_password text NOT NULL, raw_user_meta_data jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz DEFAULT now(), last_sign_in_at timestamptz,
 banned_until timestamptz, deleted_at timestamptz
);
CREATE TABLE auth.identities (id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users ON DELETE CASCADE, provider text, identity_data jsonb);
CREATE TABLE auth.sessions (id text PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE, created_at timestamptz DEFAULT now(), expires_at timestamptz NOT NULL);
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets, name text, owner_id text, metadata jsonb, body bytea NOT NULL, UNIQUE(bucket_id,name));
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON storage.objects TO authenticated;
