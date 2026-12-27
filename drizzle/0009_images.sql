CREATE TABLE "images" (
	"id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"type" text NOT NULL,
	"bytes" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_images" (
	"image_id" uuid PRIMARY KEY NOT NULL,
	"exhibit_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "circles" ADD COLUMN "icon_image_id" uuid;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "image_id" uuid;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "image_id" uuid;--> statement-breakpoint
ALTER TABLE "images" ADD CONSTRAINT "images_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_images" ADD CONSTRAINT "menu_images_image_id_images_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."images"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_images" ADD CONSTRAINT "menu_images_exhibit_id_exhibits_id_fk" FOREIGN KEY ("exhibit_id") REFERENCES "public"."exhibits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "images_event_id_index" ON "images" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "menu_images_exhibit_id_index" ON "menu_images" USING btree ("exhibit_id");--> statement-breakpoint
ALTER TABLE "circles" ADD CONSTRAINT "circles_icon_image_id_images_id_fk" FOREIGN KEY ("icon_image_id") REFERENCES "public"."images"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_image_id_images_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."images"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_image_id_images_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."images"("id") ON DELETE set null ON UPDATE no action;