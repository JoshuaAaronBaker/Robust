CREATE TYPE "public"."coverage_reason" AS ENUM('maintenance', 'warranty', 'prior_agreement', 'included_ongoing');--> statement-breakpoint
CREATE TYPE "public"."job_workflow" AS ENUM('project', 'service');--> statement-breakpoint
CREATE TYPE "public"."service_status" AS ENUM('coverage_pending', 'ready', 'in_progress', 'waiting', 'completed', 'cancelled');--> statement-breakpoint
CREATE TABLE "service_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"event" text NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_labor" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"work_date" text NOT NULL,
	"description" text NOT NULL,
	"hours" numeric(8, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"work_date" text NOT NULL,
	"description" text NOT NULL,
	"quantity" numeric(12, 2) NOT NULL,
	"unit" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "workflow" "job_workflow" DEFAULT 'project' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "service_status" "service_status";--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "coverage_reason" "coverage_reason";--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "original_project_id" uuid;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "responsible_employee_id" uuid;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "coverage_reviewer_id" uuid;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "coverage_approved_by_id" uuid;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "coverage_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "service_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "service_completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "service_location" text;--> statement-breakpoint
ALTER TABLE "service_activity" ADD CONSTRAINT "service_activity_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_activity" ADD CONSTRAINT "service_activity_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_labor" ADD CONSTRAINT "service_labor_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_labor" ADD CONSTRAINT "service_labor_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_materials" ADD CONSTRAINT "service_materials_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_materials" ADD CONSTRAINT "service_materials_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_original_project_id_jobs_id_fk" FOREIGN KEY ("original_project_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_responsible_employee_id_users_id_fk" FOREIGN KEY ("responsible_employee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_coverage_reviewer_id_users_id_fk" FOREIGN KEY ("coverage_reviewer_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_coverage_approved_by_id_users_id_fk" FOREIGN KEY ("coverage_approved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;