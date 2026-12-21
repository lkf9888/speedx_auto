import { handleAgentOrders } from "@/lib/repair-orders/agent-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => handleAgentOrders(request);
export const POST = (request: Request): Promise<Response> => handleAgentOrders(request);
