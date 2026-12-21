import { CustomerApproval } from "@/components/workbench/CustomerApproval";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ token: string }> };

/** A customer's estimate approval link: no sign-in, seven days, the estimate's lines and totals only. */
export default async function ApprovePage({ params }: Props) {
  return <CustomerApproval token={(await params).token} />;
}
