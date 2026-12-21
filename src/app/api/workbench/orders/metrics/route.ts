import { handleOrderMetrics } from "@/lib/repair-orders/metrics-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => handleOrderMetrics(request);
