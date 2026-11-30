CREATE INDEX sends_climb_date_idx ON sends(climb_id, date_sent DESC, id ASC);
DROP INDEX sends_climb_idx;
DROP INDEX sends_user_idx;
