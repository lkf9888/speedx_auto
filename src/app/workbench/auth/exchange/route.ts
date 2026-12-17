import { handleExchange } from "@/lib/workbench/car-manager-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => handleExchange(request);
