import { handleCoupons } from "@/lib/workbench/coupons-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => handleCoupons(request);
export const POST = (request: Request): Promise<Response> => handleCoupons(request);
