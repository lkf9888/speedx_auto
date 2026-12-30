import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { LangRoot } from "@/components/workbench/LangRoot";
import { OrderDesk } from "@/components/workbench/OrderDesk";
import { PlatinumNav } from "@/components/workbench/PlatinumNav";
import { ViewOnly } from "@/components/workbench/ViewOnly";
import { signedInStaff } from "@/lib/workbench/staff-roster";

export const dynamic = "force-dynamic";

/** 开单台: /workbench/orders (list), /workbench/orders/new and /workbench/orders/<id>. */
export default async function OrdersPage({ params }: { params: Promise<{ id?: string[] }> }) {
  const user = await signedInStaff(await headers());
  if (!user) redirect("/workbench");
  const { id = [] } = await params;
  if (id.length > 1) notFound();
  return (
    <LangRoot>
      {user.via === "account" && user.mods && <PlatinumNav mods={user.mods} />}
      {user.viewOnly && <ViewOnly />}
      <OrderDesk me={user.email} openId={id[0] ?? null} isOwner={user.role === "owner"} />
    </LangRoot>
  );
}
