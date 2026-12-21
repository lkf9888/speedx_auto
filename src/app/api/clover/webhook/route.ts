import { handleCloverWebhook } from "@/lib/repair-orders/pay-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (request: Request): Promise<Response> => handleCloverWebhook(request);
