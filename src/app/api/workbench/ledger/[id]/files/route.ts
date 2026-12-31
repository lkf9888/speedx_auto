import { handleLedgerFiles } from "@/lib/ledger/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
export const POST = async (request: Request, { params }: Context): Promise<Response> => handleLedgerFiles(request, (await params).id);
