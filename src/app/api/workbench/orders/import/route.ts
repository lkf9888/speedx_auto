import { handleAlldataImport } from "@/lib/repair-orders/alldata-import-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (request: Request): Promise<Response> => handleAlldataImport(request);
