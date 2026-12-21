import { cloudEnabled } from "@/server/supabase/config";
import { serverSupabase } from "@/server/supabase/client";
import { verifiedUser } from "@/server/supabase/verified-user";
import { handleMapySplit, readMapyKey } from "@/server/maps/mapy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const POST = (request: Request) =>
  handleMapySplit(request, {
    key: readMapyKey(),
    // The key costs credits, so hosted use needs a signed-in user; local demo mode has no accounts.
    signedIn: async () =>
      !cloudEnabled() || !!(await verifiedUser(await serverSupabase())),
  });
