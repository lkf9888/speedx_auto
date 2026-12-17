import { handleStart } from "@/lib/workbench/car-manager-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = (request: Request): Response => handleStart(request);
