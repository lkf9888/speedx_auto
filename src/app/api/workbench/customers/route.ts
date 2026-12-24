import { handleCustomers } from "@/lib/repair-orders/customers-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => handleCustomers(request);
export const POST = (request: Request): Promise<Response> => handleCustomers(request);
