-- First reminder consent and the one-time denial notice belong to the installation (Q115/Q191/Q255).
CREATE TABLE notification_permission (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 prompt_handled INTEGER NOT NULL DEFAULT 0 CHECK(prompt_handled IN (0,1)),
 denied_notice_shown INTEGER NOT NULL DEFAULT 0 CHECK(denied_notice_shown IN (0,1))
);
