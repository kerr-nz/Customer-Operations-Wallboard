// Tables for the agent performance reports. Created idempotently on every
// boot (both from server/bootstrapSchema.ts for fresh installs and from the
// startup block in server/routes.ts), so customer copies upgrade themselves.

export const AGENT_ANALYTICS_SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS agent_status_log (
    customer_id varchar NOT NULL,
    event_id varchar NOT NULL,
    user_id varchar NOT NULL,
    display_name varchar,
    status varchar(10) NOT NULL,
    reason_code varchar,
    reason_label varchar,
    call_id varchar,
    status_at timestamptz NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    snapshot boolean NOT NULL DEFAULT false,
    PRIMARY KEY (customer_id, event_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_agent_status_log_user_at ON agent_status_log (customer_id, user_id, status_at)`,
  `CREATE INDEX IF NOT EXISTS idx_agent_status_log_at ON agent_status_log (status_at)`,
  `CREATE TABLE IF NOT EXISTS agent_daily_summary (
    customer_id varchar NOT NULL,
    user_id varchar NOT NULL,
    date varchar(10) NOT NULL,
    display_name varchar,
    available_s integer NOT NULL DEFAULT 0,
    on_call_s integer NOT NULL DEFAULT 0,
    busy_s integer NOT NULL DEFAULT 0,
    offline_s integer NOT NULL DEFAULT 0,
    no_data_s integer NOT NULL DEFAULT 0,
    reasons jsonb NOT NULL DEFAULT '{}'::jsonb,
    rapid_toggles integer NOT NULL DEFAULT 0,
    changes integer NOT NULL DEFAULT 0,
    missed_offers integer NOT NULL DEFAULT 0,
    positive integer NOT NULL DEFAULT 0,
    neutral integer NOT NULL DEFAULT 0,
    negative integer NOT NULL DEFAULT 0,
    computed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (customer_id, user_id, date)
  )`,
  // Sentiment counts were added later; upgrade older databases in place.
  `ALTER TABLE agent_daily_summary ADD COLUMN IF NOT EXISTS positive integer NOT NULL DEFAULT 0`,
  `ALTER TABLE agent_daily_summary ADD COLUMN IF NOT EXISTS neutral integer NOT NULL DEFAULT 0`,
  `ALTER TABLE agent_daily_summary ADD COLUMN IF NOT EXISTS negative integer NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS idx_agent_daily_summary_date ON agent_daily_summary (customer_id, date)`,
  `CREATE TABLE IF NOT EXISTS agent_summary_runs (
    customer_id varchar NOT NULL,
    date varchar(10) NOT NULL,
    computed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (customer_id, date)
  )`,
  `CREATE TABLE IF NOT EXISTS agent_team_roster (
    customer_id varchar NOT NULL,
    date varchar(10) NOT NULL,
    team_id varchar NOT NULL,
    user_id varchar NOT NULL,
    display_name varchar,
    PRIMARY KEY (customer_id, date, team_id, user_id)
  )`,
  // Member email (from team availability events) for per-user Enlighten links.
  `ALTER TABLE agent_team_roster ADD COLUMN IF NOT EXISTS email varchar`,
  `CREATE INDEX IF NOT EXISTS idx_agent_team_roster_team ON agent_team_roster (customer_id, team_id, date)`,
  `CREATE TABLE IF NOT EXISTS agent_missed_offers (
    customer_id varchar NOT NULL,
    call_id varchar NOT NULL,
    user_id varchar NOT NULL,
    offered_at timestamptz NOT NULL,
    PRIMARY KEY (customer_id, call_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_agent_missed_offers_at ON agent_missed_offers (customer_id, offered_at)`,
  // One row per analysed call, credited to the user who handled it. The key
  // makes a repeated sentiment event for the same call count once.
  `CREATE TABLE IF NOT EXISTS agent_call_sentiment (
    customer_id varchar NOT NULL,
    call_id varchar NOT NULL,
    user_id varchar NOT NULL,
    sentiment varchar(10) NOT NULL,
    call_at timestamptz NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (customer_id, call_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_agent_call_sentiment_user_at ON agent_call_sentiment (customer_id, user_id, call_at)`,
  `CREATE INDEX IF NOT EXISTS idx_agent_call_sentiment_at ON agent_call_sentiment (call_at)`,
  `CREATE TABLE IF NOT EXISTS agent_status_reasons (
    customer_id varchar NOT NULL,
    status varchar(10) NOT NULL,
    code varchar NOT NULL,
    label varchar,
    display_label varchar,
    source varchar(10),
    hidden boolean NOT NULL DEFAULT false,
    first_seen timestamptz NOT NULL DEFAULT now(),
    last_seen timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (customer_id, status, code)
  )`,
  `CREATE TABLE IF NOT EXISTS agent_status_reason_labels (
    customer_id varchar NOT NULL,
    status varchar(10) NOT NULL,
    code varchar NOT NULL,
    label varchar NOT NULL,
    first_seen timestamptz NOT NULL DEFAULT now(),
    last_seen timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (customer_id, status, code, label)
  )`,
  `CREATE TABLE IF NOT EXISTS agent_recorder_uptime (
    id serial PRIMARY KEY,
    started_at timestamptz NOT NULL DEFAULT now(),
    last_seen timestamptz NOT NULL DEFAULT now()
  )`,
];
