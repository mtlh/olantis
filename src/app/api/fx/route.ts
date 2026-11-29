import { getLatestFxRates } from "@/lib/fx";
import { getUserId } from "@/lib/auth";
import { serverError } from "@/lib/api-error";

export async function GET() {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    return Response.json(await getLatestFxRates());
  } catch (error) {
    return serverError("fx:latest", error, { message: "FX rates unavailable" });
  }
}
