import type { DatabaseSync } from 'node:sqlite';

export interface MigrationReport {
  tablesEnsured: string[];
  columnsAdded: string[];
  defaultFoldersSeeded: boolean;
}

const DEFAULT_ACCOUNT_FOLDERS = [
  { name: 'Active', color: '#16a34a', is_system: 1 },
  { name: 'Archive', color: '#64748b', is_system: 1 },
  { name: 'Temp Ban', color: '#d97706', is_system: 1 },
  { name: 'Permanent Ban', color: '#dc2626', is_system: 1 },
  { name: 'Deleted', color: '#475569', is_system: 1 },
] as const;

const ACCOUNTS_UPGRADE_COLUMNS: Array<{ name: string; definition: string }> = [
  { name: 'folder_id', definition: 'INTEGER DEFAULT 1' },
  { name: 'phone_country_code', definition: 'TEXT' },
  { name: 'unfreeze_date', definition: 'DATETIME' },
  { name: 'silent_check_status', definition: 'TEXT' },
  { name: 'app_version', definition: 'TEXT' },
  { name: 'profile_gender', definition: 'TEXT' },
  { name: 'total_invites_count', definition: 'INTEGER DEFAULT 0' },
  { name: 'total_dms_count', definition: 'INTEGER DEFAULT 0' },
  { name: 'total_joins_count', definition: 'INTEGER DEFAULT 0' },
];

export function runOmniSuiteMigrations(db: DatabaseSync): MigrationReport {
  db.exec(`
    -- DB-14: account_folders
    CREATE TABLE IF NOT EXISTS account_folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      color TEXT NOT NULL DEFAULT '#0284c7',
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- DB-15: fingerprints_db
    CREATE TABLE IF NOT EXISTS fingerprints_db (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      platform TEXT NOT NULL,
      api_id INTEGER,
      api_hash TEXT,
      device_model TEXT NOT NULL,
      system_version TEXT NOT NULL,
      app_version TEXT NOT NULL,
      system_lang_code TEXT NOT NULL,
      lang_pack TEXT NOT NULL,
      lang_code TEXT NOT NULL,
      timezone TEXT NOT NULL,
      params_json TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- DB-16: sms_registration_tasks
    CREATE TABLE IF NOT EXISTS sms_registration_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      country TEXT NOT NULL,
      operator TEXT,
      phone_number TEXT,
      activation_id TEXT,
      status TEXT NOT NULL,
      password_2fa TEXT,
      fingerprint_id INTEGER,
      account_id INTEGER,
      cost REAL DEFAULT 0,
      error_message TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- DB-17: saved_interactive_posts
    CREATE TABLE IF NOT EXISTS saved_interactive_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      account_id INTEGER,
      message_text TEXT NOT NULL,
      media_path TEXT,
      media_type TEXT,
      inline_buttons_json TEXT,
      postbot_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- DB-18: account_contacts
    CREATE TABLE IF NOT EXISTS account_contacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      phone TEXT NOT NULL,
      first_name TEXT,
      last_name TEXT,
      is_mutual INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(account_id, phone)
    );

    -- DB-19: interceptor_rules
    CREATE TABLE IF NOT EXISTS interceptor_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      source_chat_id TEXT NOT NULL,
      destination_chat_id TEXT NOT NULL,
      keywords_include TEXT,
      keywords_exclude TEXT,
      replacement_rules_json TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- DB-20: forwarder_links
    CREATE TABLE IF NOT EXISTS forwarder_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supergroup_id TEXT NOT NULL,
      target_chat_id TEXT NOT NULL,
      topic_id INTEGER,
      auto_reply_sync INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    -- DB-21: warming_plan_progress
    CREATE TABLE IF NOT EXISTS warming_plan_progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER UNIQUE NOT NULL,
      plan_type TEXT NOT NULL,
      current_day INTEGER NOT NULL DEFAULT 1,
      total_days INTEGER NOT NULL,
      daily_matrix_json TEXT,
      last_executed_at DATETIME,
      is_completed INTEGER NOT NULL DEFAULT 0
    );

    -- DB-22: task_reports
    CREATE TABLE IF NOT EXISTS task_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      task_type TEXT NOT NULL,
      total_items INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      privacy_restricted_count INTEGER NOT NULL DEFAULT 0,
      flood_wait_count INTEGER NOT NULL DEFAULT 0,
      error_count INTEGER NOT NULL DEFAULT 0,
      error_log_json TEXT,
      execution_time_sec INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const existingCols = new Set(
    (db.prepare('PRAGMA table_info(accounts)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  const columnsAdded: string[] = [];

  for (const col of ACCOUNTS_UPGRADE_COLUMNS) {
    if (!existingCols.has(col.name)) {
      db.exec(`ALTER TABLE accounts ADD COLUMN ${col.name} ${col.definition}`);
      columnsAdded.push(col.name);
    }
  }

  const insertFolder = db.prepare(
    `INSERT OR IGNORE INTO account_folders (name, color, is_system) VALUES (?, ?, ?)`
  );
  for (const folder of DEFAULT_ACCOUNT_FOLDERS) {
    insertFolder.run(folder.name, folder.color, folder.is_system);
  }

  return {
    tablesEnsured: [
      'account_folders',
      'fingerprints_db',
      'sms_registration_tasks',
      'saved_interactive_posts',
      'account_contacts',
      'interceptor_rules',
      'forwarder_links',
      'warming_plan_progress',
      'task_reports',
    ],
    columnsAdded,
    defaultFoldersSeeded: true,
  };
}
