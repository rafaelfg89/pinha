CREATE TYPE "public"."club_join_policy" AS ENUM('invite', 'approval');--> statement-breakpoint
CREATE TYPE "public"."club_member_status" AS ENUM('active', 'pending', 'waitlisted', 'removed');--> statement-breakpoint
CREATE TYPE "public"."club_reaction" AS ENUM('agree', 'love', 'hmm');--> statement-breakpoint
CREATE TYPE "public"."club_role" AS ENUM('owner', 'moderator', 'member');--> statement-breakpoint
CREATE TYPE "public"."club_status" AS ENUM('active', 'read_only', 'suspended', 'closed');--> statement-breakpoint
CREATE TYPE "public"."app_locale" AS ENUM('pt', 'en', 'es');--> statement-breakpoint
CREATE TYPE "public"."notification_kind" AS ENUM('room_open', 'reply', 'join_request', 'join_approved', 'report_answered', 'moderation_warning', 'removed_from_club', 'club_read_only', 'owner_lapsing');--> statement-breakpoint
CREATE TYPE "public"."push_platform" AS ENUM('android', 'ios');--> statement-breakpoint
CREATE TYPE "public"."report_action" AS ENUM('hide_post', 'warn', 'remove_member', 'suspend_club', 'dismiss');--> statement-breakpoint
CREATE TYPE "public"."report_reason" AS ENUM('spoiler', 'offense', 'spam', 'inappropriate', 'other');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('open', 'resolved', 'dismissed');--> statement-breakpoint
CREATE TABLE "account_block" (
	"blocker_id" uuid NOT NULL,
	"blocked_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_block_blocker_id_blocked_id_pk" PRIMARY KEY("blocker_id","blocked_id")
);
--> statement-breakpoint
CREATE TABLE "club" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"about" text,
	"join_policy" "club_join_policy" DEFAULT 'invite' NOT NULL,
	"status" "club_status" DEFAULT 'active' NOT NULL,
	"member_limit" integer DEFAULT 100 NOT NULL,
	"owner_lapsed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "club_book" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"title" text NOT NULL,
	"author" text,
	"isbn" text,
	"cover_url" text,
	"chapters" integer NOT NULL,
	"current" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "club_book_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"label" text NOT NULL,
	"url" text NOT NULL,
	"partnership" boolean DEFAULT false NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "club_invite" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"created_by" uuid,
	"max_uses" integer DEFAULT 25 NOT NULL,
	"uses" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "club_meeting" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"stage_id" uuid,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"room_url" text,
	"note" text,
	"created_by" uuid,
	"opened_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "club_meeting_rsvp" (
	"meeting_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"going" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_meeting_rsvp_meeting_id_account_id_pk" PRIMARY KEY("meeting_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "club_member" (
	"club_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"role" "club_role" DEFAULT 'member' NOT NULL,
	"status" "club_member_status" DEFAULT 'active' NOT NULL,
	"progress_chapter" integer,
	"share_progress" boolean DEFAULT false NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_member_club_id_account_id_pk" PRIMARY KEY("club_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "club_post" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"stage_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"reply_to_id" uuid,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"hidden_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "club_post_reaction" (
	"post_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"kind" "club_reaction" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_post_reaction_post_id_account_id_kind_pk" PRIMARY KEY("post_id","account_id","kind")
);
--> statement-breakpoint
CREATE TABLE "club_stage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"book_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"first_chapter" integer NOT NULL,
	"last_chapter" integer NOT NULL,
	"due_on" date NOT NULL,
	CONSTRAINT "club_stage_range" CHECK ("club_stage"."first_chapter" <= "club_stage"."last_chapter")
);
--> statement-breakpoint
CREATE TABLE "content_report" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid,
	"post_id" uuid,
	"reporter_id" uuid,
	"reported_id" uuid,
	"reason" "report_reason" NOT NULL,
	"note" text,
	"status" "report_status" DEFAULT 'open' NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"action" "report_action",
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"kind" "notification_kind" NOT NULL,
	"club_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	"pushed_at" timestamp with time zone,
	"push_attempts" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_preference" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"meetings" boolean DEFAULT true NOT NULL,
	"room_open" boolean DEFAULT true NOT NULL,
	"messages" boolean DEFAULT true NOT NULL,
	"invites" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "public_profile" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text NOT NULL,
	"avatar" integer NOT NULL,
	"adult_confirmed_at" timestamp with time zone NOT NULL,
	"rules_accepted_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_profile_avatar" CHECK ("public_profile"."avatar" between 1 and 6)
);
--> statement-breakpoint
CREATE TABLE "push_token" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"token" text NOT NULL,
	"platform" "push_platform" NOT NULL,
	"locale" "app_locale" DEFAULT 'pt' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account_block" ADD CONSTRAINT "account_block_blocker_id_account_id_fk" FOREIGN KEY ("blocker_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_block" ADD CONSTRAINT "account_block_blocked_id_account_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_book" ADD CONSTRAINT "club_book_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_book_link" ADD CONSTRAINT "club_book_link_book_id_club_book_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."club_book"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_invite" ADD CONSTRAINT "club_invite_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_invite" ADD CONSTRAINT "club_invite_created_by_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_meeting" ADD CONSTRAINT "club_meeting_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_meeting" ADD CONSTRAINT "club_meeting_stage_id_club_stage_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."club_stage"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_meeting" ADD CONSTRAINT "club_meeting_created_by_account_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_meeting_rsvp" ADD CONSTRAINT "club_meeting_rsvp_meeting_id_club_meeting_id_fk" FOREIGN KEY ("meeting_id") REFERENCES "public"."club_meeting"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_meeting_rsvp" ADD CONSTRAINT "club_meeting_rsvp_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_member" ADD CONSTRAINT "club_member_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_member" ADD CONSTRAINT "club_member_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_post" ADD CONSTRAINT "club_post_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_post" ADD CONSTRAINT "club_post_stage_id_club_stage_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."club_stage"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_post" ADD CONSTRAINT "club_post_author_id_account_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_post_reaction" ADD CONSTRAINT "club_post_reaction_post_id_club_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."club_post"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_post_reaction" ADD CONSTRAINT "club_post_reaction_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_stage" ADD CONSTRAINT "club_stage_book_id_club_book_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."club_book"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_report" ADD CONSTRAINT "content_report_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_report" ADD CONSTRAINT "content_report_post_id_club_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."club_post"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_report" ADD CONSTRAINT "content_report_reporter_id_account_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_report" ADD CONSTRAINT "content_report_reported_id_account_id_fk" FOREIGN KEY ("reported_id") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_report" ADD CONSTRAINT "content_report_resolved_by_admin_account_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."admin_account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_club_id_club_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."club"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_preference" ADD CONSTRAINT "notification_preference_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_profile" ADD CONSTRAINT "public_profile_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_token" ADD CONSTRAINT "push_token_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "club_status" ON "club" USING btree ("status");--> statement-breakpoint
CREATE INDEX "club_book_club" ON "club_book" USING btree ("club_id");--> statement-breakpoint
CREATE UNIQUE INDEX "club_book_one_current" ON "club_book" USING btree ("club_id") WHERE "club_book"."current";--> statement-breakpoint
CREATE INDEX "club_book_link_book" ON "club_book_link" USING btree ("book_id");--> statement-breakpoint
CREATE UNIQUE INDEX "club_invite_code" ON "club_invite" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "club_invite_club" ON "club_invite" USING btree ("club_id");--> statement-breakpoint
CREATE INDEX "club_meeting_club" ON "club_meeting" USING btree ("club_id","starts_at");--> statement-breakpoint
CREATE INDEX "club_member_account" ON "club_member" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "club_post_stage" ON "club_post" USING btree ("stage_id","created_at");--> statement-breakpoint
CREATE INDEX "club_post_author" ON "club_post" USING btree ("author_id");--> statement-breakpoint
CREATE UNIQUE INDEX "club_stage_position" ON "club_stage" USING btree ("book_id","position");--> statement-breakpoint
CREATE INDEX "content_report_open" ON "content_report" USING btree ("status","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "content_report_once" ON "content_report" USING btree ("post_id","reporter_id") WHERE "content_report"."status" = 'open';--> statement-breakpoint
CREATE INDEX "notification_account" ON "notification" USING btree ("account_id","id");--> statement-breakpoint
CREATE INDEX "notification_push_pending" ON "notification" USING btree ("created_at") WHERE "notification"."pushed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "public_profile_public_id" ON "public_profile" USING btree ("public_id");--> statement-breakpoint
CREATE UNIQUE INDEX "push_token_token" ON "push_token" USING btree ("token");--> statement-breakpoint
CREATE INDEX "push_token_account" ON "push_token" USING btree ("account_id");