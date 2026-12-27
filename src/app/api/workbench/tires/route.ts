import { handleTires, handleTireSizes } from "@/lib/workbench/tires-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => handleTires(request);
export const POST = (request: Request): Promise<Response> => handleTireSizes(request);
