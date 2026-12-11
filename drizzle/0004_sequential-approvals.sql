CREATE TABLE "approval_route" (
	"position" integer PRIMARY KEY NOT NULL,
	"reviewer_id" uuid
);
--> statement-breakpoint
CREATE TABLE "estimate_approvals" (
	"estimate_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"reviewer_id" uuid NOT NULL,
	"approved_at" timestamp with time zone,
	CONSTRAINT "estimate_approvals_estimate_id_position_pk" PRIMARY KEY("estimate_id","position")
);
--> statement-breakpoint
ALTER TABLE "approval_route" ADD CONSTRAINT "approval_route_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_approvals" ADD CONSTRAINT "estimate_approvals_estimate_id_estimates_id_fk" FOREIGN KEY ("estimate_id") REFERENCES "public"."estimates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "estimate_approvals" ADD CONSTRAINT "estimate_approvals_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;