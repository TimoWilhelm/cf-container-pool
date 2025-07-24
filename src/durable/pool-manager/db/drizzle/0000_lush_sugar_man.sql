CREATE TABLE `containers` (
	`id` text PRIMARY KEY NOT NULL,
	`status` integer DEFAULT 0 NOT NULL,
	`startedAt` integer DEFAULT '"2025-07-24T08:39:39.627Z"' NOT NULL,
	`releasedAt` integer
);
