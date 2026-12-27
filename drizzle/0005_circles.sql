CREATE TABLE "circle_authors" (
	"circle_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"x_handle" text NOT NULL,
	CONSTRAINT "circle_authors_circle_id_position_pk" PRIMARY KEY("circle_id","position")
);
--> statement-breakpoint
CREATE TABLE "circles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "exhibits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"circle_id" uuid NOT NULL,
	"day_id" uuid NOT NULL,
	"space_raw" text DEFAULT '' NOT NULL,
	"hall" text,
	"block" text,
	"number" integer,
	"side" text,
	"visit_order" integer,
	"memo" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "circle_authors" ADD CONSTRAINT "circle_authors_circle_id_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibits" ADD CONSTRAINT "exhibits_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibits" ADD CONSTRAINT "exhibits_circle_id_circles_id_fk" FOREIGN KEY ("circle_id") REFERENCES "public"."circles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exhibits" ADD CONSTRAINT "exhibits_day_id_event_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."event_days"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exhibits_event_id_index" ON "exhibits" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "exhibits_circle_id_index" ON "exhibits" USING btree ("circle_id");--> statement-breakpoint
CREATE INDEX "exhibits_day_id_index" ON "exhibits" USING btree ("day_id");