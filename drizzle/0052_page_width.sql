ALTER TABLE "collection" ADD COLUMN "page_width" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "collection_entry" ADD COLUMN "page_width" text DEFAULT 'inherit' NOT NULL;--> statement-breakpoint
ALTER TABLE "graph" ADD COLUMN "page_width" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "publication" ADD COLUMN "page_width" text DEFAULT 'inherit' NOT NULL;