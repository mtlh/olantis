CREATE TABLE "retirement_plans" (
	"user_id" text PRIMARY KEY NOT NULL,
	"current_age" integer NOT NULL,
	"retire_age" integer NOT NULL,
	"plan_to_age" integer NOT NULL,
	"monthly_contribution" numeric NOT NULL,
	"growth_rate" numeric NOT NULL,
	"inflation_rate" numeric NOT NULL,
	"target_income_monthly" numeric,
	"include_state_pension" integer DEFAULT 1 NOT NULL,
	"state_pension_monthly" numeric,
	"ruleset_version" text NOT NULL,
	"updated_at" integer NOT NULL
);
