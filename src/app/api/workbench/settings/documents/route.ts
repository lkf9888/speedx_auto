import { handleDocSettings } from "@/lib/workbench/doc-settings-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => handleDocSettings(request);
export const PUT = (request: Request): Promise<Response> => handleDocSettings(request);
