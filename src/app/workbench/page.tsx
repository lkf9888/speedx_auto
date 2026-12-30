import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { LangRoot, SignInNotice } from "@/components/workbench/LangRoot";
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
      <LangRoot>
        <SignInNotice />
      </LangRoot>
    );
  }
  const workbench = <Workbench email={user.email} isOwner={user.role === "owner"} />;
  // Came in from Platinum (account token): show the shared platform nav bar above the workbench.
  if (user.via !== "account" || !user.mods) return <LangRoot>{workbench}</LangRoot>;
  return (
    <LangRoot>
      <PlatinumNav mods={user.mods} />
      {user.viewOnly && <ViewOnly />}
      {workbench}
    </LangRoot>
  );
}
