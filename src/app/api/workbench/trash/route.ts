import { handleTrash } from "@/lib/workbench/trash-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => handleTrash(request);
export const POST = (request: Request): Promise<Response> => handleTrash(request);
