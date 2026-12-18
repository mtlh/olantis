import { signOut } from "@workos-inc/authkit-nextjs";
import { withTelemetryFlush } from "@/lib/telemetry-route";
async function GET_unwrapped() {
  await signOut({ returnTo: "/" });
}

export const GET = withTelemetryFlush(GET_unwrapped);
