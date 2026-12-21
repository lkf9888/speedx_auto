import { handlePay } from "@/lib/repair-orders/pay-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };

export const GET = async (request: Request, { params }: Ctx): Promise<Response> => handlePay(request, (await params).token);
export const POST = async (request: Request, { params }: Ctx): Promise<Response> => handlePay(request, (await params).token);
