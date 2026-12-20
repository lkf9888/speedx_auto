import { handleLogout } from "@/lib/workbench/car-manager-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (request: Request): Response => handleLogout(request);
