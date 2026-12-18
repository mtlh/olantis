import { getSignInUrl } from "@workos-inc/authkit-nextjs";
import { redirect } from "next/navigation";
import { withTelemetryFlush } from "@/lib/telemetry-route";
async function GET_unwrapped() {
  const url = await getSignInUrl();
  redirect(url);
}

export const GET = withTelemetryFlush(GET_unwrapped);
