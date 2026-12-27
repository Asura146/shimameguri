ALTER TABLE "purchases" ALTER COLUMN "item_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "source" text DEFAULT 'planned' NOT NULL;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "event_id" uuid;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "day_id" uuid;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "place" text;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "exhibit_id" uuid;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "linked_item_id" uuid;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_day_id_event_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."event_days"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_exhibit_id_exhibits_id_fk" FOREIGN KEY ("exhibit_id") REFERENCES "public"."exhibits"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_linked_item_id_items_id_fk" FOREIGN KEY ("linked_item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "purchases_event_id_index" ON "purchases" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "purchases_day_id_index" ON "purchases" USING btree ("day_id");--> statement-breakpoint
CREATE INDEX "purchases_exhibit_id_index" ON "purchases" USING btree ("exhibit_id");--> statement-breakpoint
CREATE INDEX "purchases_linked_item_id_index" ON "purchases" USING btree ("linked_item_id");--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_source_check" CHECK (("purchases"."source" = 'planned' and "purchases"."item_id" is not null) or ("purchases"."source" = 'impulse' and "purchases"."item_id" is null and "purchases"."event_id" is not null and "purchases"."place" is not null and "purchases"."paid_amount" is not null));