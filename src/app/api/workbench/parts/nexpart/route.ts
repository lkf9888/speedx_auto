import { handleNexpartParts } from "@/lib/workbench/parts-nexpart-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => handleNexpartParts(request);
