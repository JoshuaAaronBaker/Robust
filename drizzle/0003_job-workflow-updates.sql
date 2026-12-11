ALTER TYPE "public"."job_status" ADD VALUE 'awaiting_client_po' BEFORE 'in_progress';--> statement-breakpoint
ALTER TABLE "estimates" ADD COLUMN "tax_amount" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "estimates" ADD COLUMN "shipping_amount" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "created_by_id" uuid;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "non_billable_reason" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "service_reference" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "blocker_note" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "client_po_required" boolean;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "client_po_number" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "client_po_document_url" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "client_po_recorded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;