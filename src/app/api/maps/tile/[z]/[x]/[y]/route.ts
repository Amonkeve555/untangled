import { readMapyKey } from "@/server/maps/mapy";
import { handleMapyTile } from "@/server/maps/tiles";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Access is checked by the signed token from /api/maps/route, not per tile.
export const GET = async (
  request: Request,
  context: { params: Promise<{ z: string; x: string; y: string }> },
) => handleMapyTile(request, await context.params, { key: readMapyKey() });
