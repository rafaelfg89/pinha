CREATE TYPE "public"."admin_role" AS ENUM('admin', 'analyst');--> statement-breakpoint
CREATE TYPE "public"."book_format" AS ENUM('pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz', 'txt');--> statement-breakpoint
CREATE TYPE "public"."entitlement_status" AS ENUM('active', 'grace', 'on_hold', 'expired', 'revoked', 'refunded', 'pending');--> statement-breakpoint
CREATE TYPE "public"."platform" AS ENUM('ios', 'android', 'windows', 'web');--> statement-breakpoint
CREATE TYPE "public"."privacy_request_kind" AS ENUM('export', 'delete');--> statement-breakpoint
CREATE TYPE "public"."social_provider" AS ENUM('google', 'apple');--> statement-breakpoint
CREATE TYPE "public"."oauth_return_kind" AS ENUM('loopback', 'deeplink', 'web');--> statement-breakpoint
CREATE TYPE "public"."store" AS ENUM('apple', 'google', 'microsoft');--> statement-breakpoint
CREATE TABLE "account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pseudonym" text NOT NULL,
	"email_hash" text,
	"email_encrypted" text,
	"store_account_token" uuid DEFAULT gen_random_uuid() NOT NULL,
	"sessions_valid_after" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"role" "admin_role" DEFAULT 'analyst' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "admin_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"admin_id" uuid NOT NULL,
	"action" text NOT NULL,
	"target_type" text,
	"target" text,
	"ip" text,
	"detail" jsonb
);
--> statement-breakpoint
CREATE TABLE "analytics_consent" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"granted" boolean NOT NULL,
	"notice_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "analytics_rejection" (
	"day" date NOT NULL,
	"reason" text NOT NULL,
	"event_name" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "analytics_rejection_day_reason_event_name_pk" PRIMARY KEY("day","reason","event_name")
);
--> statement-breakpoint
CREATE TABLE "apple_revocation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_encrypted" text NOT NULL,
	"client_id" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blob" (
	"sha256" text PRIMARY KEY NOT NULL,
	"size_bytes" bigint NOT NULL,
	"storage_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cloud_file" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"md5" text NOT NULL,
	"sha256" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"format" "book_format" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_metrics" (
	"day" date NOT NULL,
	"platform" text NOT NULL,
	"metric" text NOT NULL,
	"value" numeric NOT NULL,
	CONSTRAINT "daily_metrics_day_platform_metric_pk" PRIMARY KEY("day","platform","metric")
);
--> statement-breakpoint
CREATE TABLE "device_session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"device_id" text NOT NULL,
	"platform" "platform",
	"app_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"replaced_by" uuid
);
--> statement-breakpoint
CREATE TABLE "entitlement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid,
	"store" "store" NOT NULL,
	"store_ref" text NOT NULL,
	"product_id" text NOT NULL,
	"status" "entitlement_status" NOT NULL,
	"expires_at" timestamp with time zone,
	"auto_renew" boolean DEFAULT true NOT NULL,
	"environment" text DEFAULT 'production' NOT NULL,
	"cancel_reason" text,
	"last_verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"event_id" uuid NOT NULL,
	"ts" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"anon_id" uuid NOT NULL,
	"user_id" uuid,
	"platform" "platform" NOT NULL,
	"app_version" text NOT NULL,
	"name" text NOT NULL,
	"props" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"schema_version" integer NOT NULL,
	CONSTRAINT "events_event_id_ts_pk" PRIMARY KEY("event_id","ts")
) PARTITION BY RANGE ("ts");
--> statement-breakpoint
CREATE TABLE "identities" (
	"anon_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauth_flow" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"state_hash" text NOT NULL,
	"nonce" text NOT NULL,
	"code_challenge" text NOT NULL,
	"return_kind" "oauth_return_kind" NOT NULL,
	"return_port" integer,
	"app_state" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"callback_at" timestamp with time zone,
	"account_id" uuid,
	"handoff_hash" text,
	"handoff_expires_at" timestamp with time zone,
	"handoff_consumed_at" timestamp with time zone,
	CONSTRAINT "oauth_flow_port" CHECK ("oauth_flow"."return_port" is null or "oauth_flow"."return_port" between 1024 and 65535)
);
--> statement-breakpoint
CREATE TABLE "privacy_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "privacy_request_kind" NOT NULL,
	"origin" text NOT NULL,
	"subject_pseudonym" text NOT NULL,
	"admin_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"summary" jsonb
);
--> statement-breakpoint
CREATE TABLE "social_identity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"provider" "social_provider" NOT NULL,
	"subject" text NOT NULL,
	"apple_refresh_token_encrypted" text,
	"apple_client_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store" "store" NOT NULL,
	"notification_id" text NOT NULL,
	"type" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"result" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_product" (
	"store" "store" NOT NULL,
	"product_id" text NOT NULL,
	"period" text NOT NULL,
	"price_cents" integer NOT NULL,
	"currency" text DEFAULT 'BRL' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "store_product_store_product_id_pk" PRIMARY KEY("store","product_id"),
	CONSTRAINT "store_product_price" CHECK ("store_product"."price_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sync_item" (
	"account_id" uuid NOT NULL,
	"collection" text NOT NULL,
	"id" uuid NOT NULL,
	"rev" bigint NOT NULL,
	"natural_key" text,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"client_updated_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	"device_id" text,
	"server_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_item_account_id_collection_id_pk" PRIMARY KEY("account_id","collection","id")
);
--> statement-breakpoint
CREATE TABLE "sync_state" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"rev" bigint DEFAULT 0 NOT NULL,
	"floor_rev" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "upload_session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"md5" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"format" "book_format" NOT NULL,
	"received_bytes" bigint DEFAULT 0 NOT NULL,
	"temp_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "upload_session_progress" CHECK ("upload_session"."received_bytes" between 0 and "upload_session"."size_bytes")
);
--> statement-breakpoint
ALTER TABLE "admin_audit" ADD CONSTRAINT "admin_audit_admin_id_admin_account_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analytics_consent" ADD CONSTRAINT "analytics_consent_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cloud_file" ADD CONSTRAINT "cloud_file_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cloud_file" ADD CONSTRAINT "cloud_file_sha256_blob_sha256_fk" FOREIGN KEY ("sha256") REFERENCES "public"."blob"("sha256") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_session" ADD CONSTRAINT "device_session_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entitlement" ADD CONSTRAINT "entitlement_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identities" ADD CONSTRAINT "identities_user_id_account_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oauth_flow" ADD CONSTRAINT "oauth_flow_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "privacy_request" ADD CONSTRAINT "privacy_request_admin_id_admin_account_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_identity" ADD CONSTRAINT "social_identity_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_item" ADD CONSTRAINT "sync_item_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_state" ADD CONSTRAINT "sync_state_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_session" ADD CONSTRAINT "upload_session_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "account_pseudonym_unique" ON "account" USING btree ("pseudonym");--> statement-breakpoint
CREATE UNIQUE INDEX "account_email_hash_unique" ON "account" USING btree ("email_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "account_store_token_unique" ON "account" USING btree ("store_account_token");--> statement-breakpoint
CREATE UNIQUE INDEX "admin_account_email" ON "admin_account" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "admin_audit_at" ON "admin_audit" USING btree ("at");--> statement-breakpoint
CREATE INDEX "admin_audit_admin" ON "admin_audit" USING btree ("admin_id");--> statement-breakpoint
CREATE INDEX "analytics_consent_account" ON "analytics_consent" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "cloud_file_account_md5" ON "cloud_file" USING btree ("account_id","md5");--> statement-breakpoint
CREATE INDEX "cloud_file_sha256" ON "cloud_file" USING btree ("sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "device_session_token_hash" ON "device_session" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "device_session_account_device" ON "device_session" USING btree ("account_id","device_id");--> statement-breakpoint
CREATE UNIQUE INDEX "entitlement_store_ref" ON "entitlement" USING btree ("store","store_ref");--> statement-breakpoint
CREATE INDEX "entitlement_account" ON "entitlement" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "events_name_ts" ON "events" USING btree ("name","ts");--> statement-breakpoint
CREATE INDEX "events_anon_ts" ON "events" USING btree ("anon_id","ts");--> statement-breakpoint
CREATE INDEX "events_user" ON "events" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "identities_user" ON "identities" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "oauth_flow_state_hash" ON "oauth_flow" USING btree ("state_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "oauth_flow_handoff_hash" ON "oauth_flow" USING btree ("handoff_hash");--> statement-breakpoint
CREATE INDEX "privacy_request_created" ON "privacy_request" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "social_identity_provider_subject" ON "social_identity" USING btree ("provider","subject");--> statement-breakpoint
CREATE INDEX "social_identity_account" ON "social_identity" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "store_event_notification" ON "store_event" USING btree ("store","notification_id");--> statement-breakpoint
CREATE INDEX "sync_item_account_rev" ON "sync_item" USING btree ("account_id","rev");--> statement-breakpoint
CREATE UNIQUE INDEX "sync_item_natural_key" ON "sync_item" USING btree ("account_id","collection","natural_key");--> statement-breakpoint
CREATE INDEX "upload_session_account" ON "upload_session" USING btree ("account_id");--> statement-breakpoint
-- Escrito a mao: o Drizzle nao cria particao. Uma por mes, criada por esta
-- funcao (idempotente) na migracao e pelo laco diario em jobs/index.ts. A
-- retencao de 12 meses apaga a particao inteira, que e instantaneo e nao
-- deixa tupla morta para o vacuum.
CREATE OR REPLACE FUNCTION ensure_events_partition(month_start date) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  first_day date := date_trunc('month', month_start)::date;
  part_name text := format('events_%s', to_char(first_day, 'YYYY_MM'));
BEGIN
  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS %I PARTITION OF events FOR VALUES FROM (%L) TO (%L)',
    part_name, first_day, (first_day + interval '1 month')::date
  );
  RETURN part_name;
END;
$$;
--> statement-breakpoint
SELECT ensure_events_partition((date_trunc('month', now()) + make_interval(months => m))::date)
FROM generate_series(-1, 2) AS m;
