-- "Manter" in the time zone banner belongs to the installation and keeps the refused zone (Q137/Q179/Q328).
CREATE TABLE timezone_prompt (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 kept_timezone TEXT
);
