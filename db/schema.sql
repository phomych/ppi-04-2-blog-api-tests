CREATE TABLE IF NOT EXISTS posts (
  id         integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_id  text        NOT NULL CHECK (author_id <> ''),
  title      text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  content    text        NOT NULL CHECK (char_length(content) BETWEEN 1 AND 50000),
  tags       text[]      NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 10),
  status     text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS posts_created_at_idx ON posts (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS posts_tags_idx ON posts USING gin (tags);
