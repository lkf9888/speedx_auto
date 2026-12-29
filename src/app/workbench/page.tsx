import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { PlatinumNav } from "@/components/workbench/PlatinumNav";
import { ViewOnly } from "@/components/workbench/ViewOnly";
import { Workbench } from "@/components/workbench/Workbench";
import { carManagerConfig, carManagerEnabled } from "@/lib/workbench/car-manager-auth";
import { signedInStaff } from "@/lib/workbench/staff-roster";

export const dynamic = "force-dynamic";

export default async function WorkbenchPage() {
  const user = await signedInStaff(await headers());
  if (!user) {
    // One sign-in page: /workbench/auth/start takes the browser to chebot and back.
    if (carManagerEnabled() && carManagerConfig()?.appUrl) redirect("/workbench/auth/start");
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 px-6 text-center">
        <h1 className="text-xl font-bold">Fixdesk</h1>
        <p className="text-sm leading-6 text-ink-600">
          请从网站的“员工登录 → Fixdesk”进入，用店里的员工账号登录后再打开这个页面。
        </p>
      </main>
    );
  }
  const workbench = <Workbench email={user.email} isOwner={user.role === "owner"} />;
  // Came in from Platinum (account token): show the shared platform nav bar above the workbench.
  if (user.via !== "account" || !user.mods) return workbench;
  return (
    <>
      <PlatinumNav mods={user.mods} />
      {user.viewOnly && <ViewOnly />}
      {workbench}
    </>
  );
}
