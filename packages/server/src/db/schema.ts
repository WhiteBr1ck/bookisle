import type { DatabaseSync } from 'node:sqlite';

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        email TEXT UNIQUE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        avatar_color TEXT NOT NULL DEFAULT '#0F766E',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ledgers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'CNY',
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT 'book',
        created_by_user_id TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ledger_members (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        display_name TEXT NOT NULL,
        role TEXT NOT NULL,
        is_virtual INTEGER NOT NULL DEFAULT 0,
        avatar_color TEXT NOT NULL DEFAULT '#0F766E',
        status TEXT NOT NULL DEFAULT 'active',
        joined_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(ledger_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS ledger_invites (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        code TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL,
        target_virtual_member_id TEXT REFERENCES ledger_members(id) ON DELETE SET NULL,
        max_uses INTEGER,
        used_count INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT,
        revoked INTEGER NOT NULL DEFAULT 0,
        created_by_user_id TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'cash',
        initial_balance_cents INTEGER NOT NULL DEFAULT 0,
        icon TEXT NOT NULL DEFAULT 'wallet',
        color TEXT NOT NULL DEFAULT '#0F766E',
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT 'tag',
        color TEXT NOT NULL DEFAULT '#0F766E',
        parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_system INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#0F766E',
        created_at TEXT NOT NULL,
        UNIQUE(ledger_id, name)
      );

      CREATE TABLE IF NOT EXISTS recurring_rules (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
        category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
        account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
        to_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
        frequency TEXT NOT NULL,
        interval_count INTEGER NOT NULL DEFAULT 1 CHECK(interval_count >= 1),
        day_of_month INTEGER,
        day_of_week INTEGER,
        next_run_date TEXT NOT NULL,
        end_date TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        note TEXT NOT NULL DEFAULT '',
        tag_ids_json TEXT NOT NULL DEFAULT '[]',
        is_split INTEGER NOT NULL DEFAULT 0,
        split_config_json TEXT,
        last_run_at TEXT,
        created_by_user_id TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS transactions (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
        currency TEXT NOT NULL DEFAULT 'CNY',
        note TEXT NOT NULL DEFAULT '',
        occurred_at TEXT NOT NULL,
        category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
        account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
        from_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
        to_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
        related_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
        reimbursement_status TEXT NOT NULL DEFAULT 'none',
        is_split INTEGER NOT NULL DEFAULT 0,
        split_mode TEXT,
        split_direction TEXT,
        split_result_json TEXT,
        created_by_user_id TEXT NOT NULL REFERENCES users(id),
        recurring_rule_id TEXT REFERENCES recurring_rules(id) ON DELETE SET NULL,
        recurring_occurrence_date TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS transaction_tags (
        transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (transaction_id, tag_id)
      );

      CREATE TABLE IF NOT EXISTS transaction_split_payers (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        member_id TEXT NOT NULL REFERENCES ledger_members(id) ON DELETE RESTRICT,
        amount_cents INTEGER NOT NULL CHECK(amount_cents >= 0),
        UNIQUE(transaction_id, member_id)
      );

      CREATE TABLE IF NOT EXISTS transaction_split_participants (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
        member_id TEXT NOT NULL REFERENCES ledger_members(id) ON DELETE RESTRICT,
        amount_cents INTEGER NOT NULL CHECK(amount_cents >= 0),
        base_cents INTEGER NOT NULL CHECK(base_cents >= 0),
        remainder_cents INTEGER NOT NULL DEFAULT 0 CHECK(remainder_cents >= 0),
        basis_points INTEGER,
        shares INTEGER,
        UNIQUE(transaction_id, member_id)
      );

      CREATE TABLE IF NOT EXISTS settlements (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        from_member_id TEXT NOT NULL REFERENCES ledger_members(id) ON DELETE RESTRICT,
        to_member_id TEXT NOT NULL REFERENCES ledger_members(id) ON DELETE RESTRICT,
        amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
        settled_at TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        created_by_user_id TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK(size_bytes >= 0),
        storage_rel_path TEXT NOT NULL,
        created_by_user_id TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS quick_templates (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        amount_cents INTEGER,
        category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
        account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
        to_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
        note TEXT NOT NULL DEFAULT '',
        tag_ids_json TEXT NOT NULL DEFAULT '[]',
        is_split INTEGER NOT NULL DEFAULT 0,
        split_config_json TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_by_user_id TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        ledger_id TEXT NOT NULL REFERENCES ledgers(id) ON DELETE CASCADE,
        actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        actor_member_id TEXT REFERENCES ledger_members(id) ON DELETE SET NULL,
        actor_name TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        summary TEXT NOT NULL,
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
      CREATE INDEX IF NOT EXISTS idx_ledger_members_ledger ON ledger_members(ledger_id);
      CREATE INDEX IF NOT EXISTS idx_ledger_members_user ON ledger_members(user_id);
      CREATE INDEX IF NOT EXISTS idx_ledger_invites_ledger ON ledger_invites(ledger_id);
      CREATE INDEX IF NOT EXISTS idx_accounts_ledger ON accounts(ledger_id);
      CREATE INDEX IF NOT EXISTS idx_categories_ledger ON categories(ledger_id, type);
      CREATE INDEX IF NOT EXISTS idx_tags_ledger ON tags(ledger_id);
      CREATE INDEX IF NOT EXISTS idx_transactions_ledger_occurred ON transactions(ledger_id, occurred_at DESC);
      CREATE INDEX IF NOT EXISTS idx_transactions_ledger_type ON transactions(ledger_id, type);
      CREATE INDEX IF NOT EXISTS idx_transactions_ledger_category ON transactions(ledger_id, category_id);
      CREATE INDEX IF NOT EXISTS idx_transactions_ledger_split ON transactions(ledger_id, is_split);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_recurring_unique
        ON transactions(recurring_rule_id, recurring_occurrence_date)
        WHERE recurring_rule_id IS NOT NULL AND recurring_occurrence_date IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_split_payers_tx ON transaction_split_payers(transaction_id);
      CREATE INDEX IF NOT EXISTS idx_split_payers_ledger_member ON transaction_split_payers(ledger_id, member_id);
      CREATE INDEX IF NOT EXISTS idx_split_participants_tx ON transaction_split_participants(transaction_id);
      CREATE INDEX IF NOT EXISTS idx_split_participants_ledger_member ON transaction_split_participants(ledger_id, member_id);
      CREATE INDEX IF NOT EXISTS idx_settlements_ledger_settled ON settlements(ledger_id, settled_at DESC);
      CREATE INDEX IF NOT EXISTS idx_attachments_ledger_tx ON attachments(ledger_id, transaction_id);
      CREATE INDEX IF NOT EXISTS idx_recurring_due ON recurring_rules(ledger_id, is_active, next_run_date);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_ledger_created ON audit_logs(ledger_id, created_at DESC);
    `,
  },
  {
    version: 2,
    name: 'add_user_is_admin',
    sql: `
      ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 3,
    name: 'add_user_api_keys',
    sql: `
      CREATE TABLE IF NOT EXISTS user_api_keys (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        key_prefix TEXT NOT NULL,
        key_hash TEXT NOT NULL UNIQUE,
        last_used_at TEXT,
        revoked INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_user_api_keys_user ON user_api_keys(user_id, revoked);
      CREATE INDEX IF NOT EXISTS idx_user_api_keys_hash ON user_api_keys(key_hash);
    `,
  },
];

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((r) => Number(r.version)));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        new Date().toISOString()
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
