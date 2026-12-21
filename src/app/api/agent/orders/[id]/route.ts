import { handleAgentOrder } from "@/lib/repair-orders/agent-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export const GET = async (request: Request, { params }: Context): Promise<Response> => handleAgentOrder(request, (await params).id);
export const POST = async (request: Request, { params }: Context): Promise<Response> => handleAgentOrder(request, (await params).id);
