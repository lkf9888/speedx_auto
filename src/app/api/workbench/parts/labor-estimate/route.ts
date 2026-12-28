import { handleLaborEstimate } from "@/lib/workbench/labor-estimate-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (request: Request): Promise<Response> => handleLaborEstimate(request);
