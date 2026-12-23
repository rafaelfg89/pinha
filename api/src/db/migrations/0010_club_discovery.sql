CREATE TYPE "public"."club_listing" AS ENUM('hidden', 'pending', 'listed', 'rejected');--> statement-breakpoint
ALTER TYPE "public"."club_join_policy" ADD VALUE 'open';--> statement-breakpoint
ALTER TYPE "public"."notification_kind" ADD VALUE 'club_listed';--> statement-breakpoint
ALTER TYPE "public"."notification_kind" ADD VALUE 'club_listing_rejected';--> statement-breakpoint
ALTER TABLE "club" ADD COLUMN "listing" "club_listing" DEFAULT 'hidden' NOT NULL;--> statement-breakpoint
ALTER TABLE "club" ADD COLUMN "listing_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "club" ADD COLUMN "listing_reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "club_book" ADD COLUMN "upcoming_position" integer;--> statement-breakpoint
CREATE INDEX "club_listing" ON "club" USING btree ("listing");