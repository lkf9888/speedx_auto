import { handleMedia } from "@/lib/messaging/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; mediaId: string }> };

export const GET = async (request: Request, { params }: Context): Promise<Response> => {
  const { id, mediaId } = await params;
  return handleMedia(request, id, mediaId);
};
