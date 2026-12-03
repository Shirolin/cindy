import type Database from 'better-sqlite3';

function run(db: Database.Database): void {
  const columns = db.prepare("PRAGMA table_info('bot_profiles')").all() as { name: string }[];
  if (columns.length === 0 || columns.some(({ name }) => name === 'status_artwork')) return;

  db.exec("ALTER TABLE bot_profiles ADD COLUMN status_artwork text DEFAULT '' NOT NULL");
}

module.exports = { run };
