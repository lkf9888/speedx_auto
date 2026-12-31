import { handleChebot } from "@/lib/repair-orders/agent-chebot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (request: Request): Promise<Response> => handleChebot(request);
