-- Account-owned map of Android schedules. Rebuilt from the local projection (spec/00 §13.7).
CREATE TABLE notification_schedule (
 account_id TEXT NOT NULL REFERENCES account_storage(account_id),
 notification_id TEXT NOT NULL,
 notification_payload TEXT NOT NULL CHECK(json_type(notification_payload)='object'),
 profile_timezone TEXT NOT NULL,
 PRIMARY KEY(account_id, notification_id)
);
