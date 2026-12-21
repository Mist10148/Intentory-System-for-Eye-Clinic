CREATE TABLE phase0.walkthroughs (
  slug text PRIMARY KEY,
  fixture jsonb NOT NULL CHECK (jsonb_typeof(fixture) = 'object')
);
