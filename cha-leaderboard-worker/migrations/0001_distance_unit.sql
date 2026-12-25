-- 0001_distance_unit.sql — existing cha-leaderboard D1 databases
-- wrangler d1 execute cha-leaderboard --file=migrations/0001_distance_unit.sql --remote
--
-- v3~v6 clients posted the simulation distance (1 km = 320 units) while the
-- board printed it as metres ("3.92 km" showed as "1.25 km"). New clients send
-- metres with distanceUnit:"m"; legacy rows keep 'sim' and are converted on
-- read when the client asks for GET /scores?units=m.
ALTER TABLE scores ADD COLUMN distance_unit TEXT NOT NULL DEFAULT 'sim';
