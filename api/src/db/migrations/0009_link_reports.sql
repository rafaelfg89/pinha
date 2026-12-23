ALTER TYPE "public"."report_action" ADD VALUE 'remove_link';--> statement-breakpoint
ALTER TYPE "public"."report_reason" ADD VALUE 'scam';--> statement-breakpoint
ALTER TABLE "content_report" ADD COLUMN "link_id" uuid;--> statement-breakpoint
ALTER TABLE "content_report" ADD COLUMN "link_url" text;--> statement-breakpoint
ALTER TABLE "content_report" ADD CONSTRAINT "content_report_link_id_club_book_link_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."club_book_link"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "content_report_link_once" ON "content_report" USING btree ("club_id","link_url","reporter_id") WHERE "content_report"."status" = 'open' and "content_report"."link_url" is not null;