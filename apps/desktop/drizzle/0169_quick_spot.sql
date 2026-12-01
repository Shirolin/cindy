-- 0169: bot_profiles 增加 status_artwork（伙伴按状态分设头像的 JSON 映射）。
-- SQLite 的 ALTER TABLE ADD COLUMN 无 IF NOT EXISTS 语义，且合成/残缺库里可能没有
-- bot_profiles，无法安全重放；实际加列在配套脚本 drizzle/scripts/0169_quick_spot.ts
-- 里用 PRAGMA table_info 守卫完成。
SELECT 1;
