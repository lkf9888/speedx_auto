import { handleDemoSeed } from "@/lib/demo/seed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Local demo only: fills the in-memory workbench with made-up data; 404 everywhere else. */
export const POST = (request: Request): Promise<Response> => handleDemoSeed(request);
