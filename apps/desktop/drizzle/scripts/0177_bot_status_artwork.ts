import type Database from 'better-sqlite3';

function run(db: Database.Database): void {
  const columns = db.prepare('PRAGMA table_info(bot_profiles)').all() as Array<{ name: string }>;
  if (columns.length && !columns.some(column => column.name === 'status_artwork')) {
    db.exec("ALTER TABLE bot_profiles ADD COLUMN status_artwork TEXT NOT NULL DEFAULT ''");
  }
}

module.exports = { run };
