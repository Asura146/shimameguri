CREATE TABLE "map_pages" (
	"image_id" uuid PRIMARY KEY NOT NULL,
	"map_id" uuid NOT NULL,
	"page_no" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "maps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"day_id" uuid,
	"name" text NOT NULL,
	"page_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pins" (
	"page_id" uuid NOT NULL,
	"exhibit_id" uuid NOT NULL,
	"x" double precision NOT NULL,
	"y" double precision NOT NULL,
	CONSTRAINT "pins_page_id_exhibit_id_pk" PRIMARY KEY("page_id","exhibit_id")
);
--> statement-breakpoint
ALTER TABLE "map_pages" ADD CONSTRAINT "map_pages_image_id_images_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."images"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "map_pages" ADD CONSTRAINT "map_pages_map_id_maps_id_fk" FOREIGN KEY ("map_id") REFERENCES "public"."maps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maps" ADD CONSTRAINT "maps_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maps" ADD CONSTRAINT "maps_day_id_event_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."event_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pins" ADD CONSTRAINT "pins_page_id_map_pages_image_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."map_pages"("image_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pins" ADD CONSTRAINT "pins_exhibit_id_exhibits_id_fk" FOREIGN KEY ("exhibit_id") REFERENCES "public"."exhibits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "map_pages_map_id_page_no_index" ON "map_pages" USING btree ("map_id","page_no");--> statement-breakpoint
CREATE INDEX "maps_event_id_index" ON "maps" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "maps_day_id_index" ON "maps" USING btree ("day_id");--> statement-breakpoint
CREATE INDEX "pins_exhibit_id_index" ON "pins" USING btree ("exhibit_id");