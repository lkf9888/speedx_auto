import { handlePartCheck } from "@/lib/workbench/part-check-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (request: Request): Promise<Response> => handlePartCheck(request);
