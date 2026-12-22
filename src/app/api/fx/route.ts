import { getLatestFxRates } from "@/lib/fx";
import { withUser } from "@/lib/api-route";

async function GET_unwrapped() {
  return Response.json(await getLatestFxRates());
}

export const GET = withUser(GET_unwrapped, {
  error: { scope: "fx:latest", message: "FX rates unavailable" },
});
