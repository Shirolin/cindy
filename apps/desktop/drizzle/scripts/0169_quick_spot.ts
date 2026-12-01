import type Database from 'better-sqlite3';

/**
 * 0169 — 幂等添加 bot_profiles.status_artwork。
 *
 * SQLite 的 ALTER TABLE ADD COLUMN 不能安全重放（无 IF NOT EXISTS 语义），所以 SQL 文件
 * 只保留占位查询，这里用 PRAGMA table_info 守卫加列（模式同 0075/0076）。
 * 表不存在时直接跳过：真实库自 0103 起必有 bot_profiles，缺表只会出现在合成/残缺夹具里。
 *
 * ⚠ 本脚本必须保持 CommonJS（function + module.exports），禁止顶层 ESM export /
 * value import——生产 Electron 以 raw 形式 require() 加载。
 */
function tableColumnNames(db: Database.Database, tableName: string): string[] {
  return db
    .prepare(`PRAGMA table_info('${tableName}')`)
    .all()
    .map((row) => String((row as { name: unknown }).name));
}

function run(db: Database.Database): void {
  const columns = new Set(tableColumnNames(db, 'bot_profiles'));
  if (columns.size === 0) return;
  if (!columns.has('status_artwork')) {
    db.exec("ALTER TABLE bot_profiles ADD COLUMN status_artwork text DEFAULT '' NOT NULL");
  }
}

module.exports = { run };
