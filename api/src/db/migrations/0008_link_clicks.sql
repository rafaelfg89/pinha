CREATE TABLE "club_link_click" (
	"link_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"day" date NOT NULL,
	CONSTRAINT "club_link_click_link_id_account_id_day_pk" PRIMARY KEY("link_id","account_id","day")
);
--> statement-breakpoint
ALTER TABLE "club_link_click" ADD CONSTRAINT "club_link_click_link_id_club_book_link_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."club_book_link"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_link_click" ADD CONSTRAINT "club_link_click_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "club_link_click_day" ON "club_link_click" USING btree ("day");