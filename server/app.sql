CREATE TABLE school_private.account_keys(owner_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE, ciphertext text);
CREATE TABLE school_private.transfers(id text PRIMARY KEY, created_at timestamptz DEFAULT now(), report jsonb NOT NULL);
CREATE TABLE school_private.login_limits(id text PRIMARY KEY, starts_at timestamptz NOT NULL, attempts integer NOT NULL);
