import { handleFleet } from "@/lib/repair-orders/fleet-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => handleFleet(request);
