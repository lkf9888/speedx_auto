import { handleLedgerFile } from "@/lib/ledger/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; fileId: string }> };
const handler = async (request: Request, { params }: Context): Promise<Response> => {
  const { id, fileId } = await params;
  return handleLedgerFile(request, id, fileId);
};
export const GET = handler;
export const DELETE = handler;
