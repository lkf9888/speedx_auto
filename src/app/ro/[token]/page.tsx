import { CustomerOrder } from "@/components/workbench/CustomerOrder";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ token: string }> };

/** An order's customer link: no sign-in; approval, PDF copies and Clover payment. */
export default async function OrderSharePage({ params }: Props) {
  return <CustomerOrder token={(await params).token} />;
}
