import { handleLedgerAccount } from "@/lib/ledger/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const handler = async (request: Request, { params }: Context): Promise<Response> => handleLedgerAccount(request, (await params).id);
export const GET = handler;
export const POST = handler;
