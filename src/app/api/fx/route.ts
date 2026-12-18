import { getLatestFxRates } from "@/lib/fx";
import { getUserId } from "@/lib/auth";
import { serverError } from "@/lib/api-error";
import { withTelemetryFlush } from "@/lib/telemetry-route";

async function GET_unwrapped() {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    return Response.json(await getLatestFxRates());
  } catch (error) {
    return serverError("fx:latest", error, { message: "FX rates unavailable" });
  }
}

export const GET = withTelemetryFlush(GET_unwrapped);
