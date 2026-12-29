CREATE TABLE "errands" (
	"id" uuid PRIMARY KEY NOT NULL,
	"purchase_id" uuid NOT NULL,
	"group_id" uuid,
	"assignee_id" uuid NOT NULL,
	"assignee_event_id" uuid,
	"max_price" integer,
	"fallback" text NOT NULL,
	"request_status" text DEFAULT 'pending' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"accepted_at" timestamp with time zone,
	"handed_over" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "errands" ADD CONSTRAINT "errands_purchase_id_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."purchases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "errands" ADD CONSTRAINT "errands_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "errands" ADD CONSTRAINT "errands_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "errands" ADD CONSTRAINT "errands_assignee_event_id_events_id_fk" FOREIGN KEY ("assignee_event_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "errands_active_index" ON "errands" USING btree ("purchase_id") WHERE "errands"."request_status" in ('pending', 'accepted');--> statement-breakpoint
CREATE INDEX "errands_purchase_id_index" ON "errands" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "errands_group_id_index" ON "errands" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "errands_assignee_id_index" ON "errands" USING btree ("assignee_id");--> statement-breakpoint
CREATE INDEX "errands_assignee_event_id_index" ON "errands" USING btree ("assignee_event_id");