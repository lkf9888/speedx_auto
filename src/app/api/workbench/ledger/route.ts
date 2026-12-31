import { handleLedger } from "@/lib/ledger/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> => handleLedger(request);
export const POST = (request: Request): Promise<Response> => handleLedger(request);
