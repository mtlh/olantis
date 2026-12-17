-- Retirement plans become named, switchable profiles. Existing single rows are
-- copied across as the active "Base plan" before the old table is dropped.
ALTER TABLE "retirement_plans" RENAME TO "retirement_plans_legacy";--> statement-breakpoint
ALTER TABLE "retirement_plans_legacy" RENAME CONSTRAINT "retirement_plans_pkey" TO "retirement_plans_legacy_pkey";--> statement-breakpoint
CREATE TABLE "retirement_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"is_active" integer DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"current_age" integer NOT NULL,
	"retire_age" integer NOT NULL,
	"plan_to_age" integer NOT NULL,
	"monthly_contribution" numeric NOT NULL,
	"growth_rate" numeric NOT NULL,
	"inflation_rate" numeric NOT NULL,
	"withdrawal_rate" numeric DEFAULT 0.04 NOT NULL,
	"target_income_monthly" numeric,
	"include_state_pension" integer DEFAULT 1 NOT NULL,
	"state_pension_monthly" numeric,
	"ruleset_version" text NOT NULL,
	"created_at" integer NOT NULL,
	"updated_at" integer NOT NULL
);--> statement-breakpoint
CREATE INDEX "retirement_plans_user_id_idx" ON "retirement_plans" USING btree ("user_id");--> statement-breakpoint
INSERT INTO "retirement_plans" (
	"id",
	"user_id",
	"name",
	"is_active",
	"sort_order",
	"current_age",
	"retire_age",
	"plan_to_age",
	"monthly_contribution",
	"growth_rate",
	"inflation_rate",
	"withdrawal_rate",
	"target_income_monthly",
	"include_state_pension",
	"state_pension_monthly",
	"ruleset_version",
	"created_at",
	"updated_at"
)
SELECT
	gen_random_uuid()::text,
	"user_id",
	'Base plan',
	1,
	1,
	"current_age",
	"retire_age",
	"plan_to_age",
	"monthly_contribution",
	"growth_rate",
	"inflation_rate",
	"withdrawal_rate",
	"target_income_monthly",
	"include_state_pension",
	"state_pension_monthly",
	"ruleset_version",
	"updated_at",
	"updated_at"
FROM "retirement_plans_legacy";--> statement-breakpoint
DROP TABLE "retirement_plans_legacy";
