import { CustomerPay } from "@/components/workbench/CustomerPay";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ token: string }> };

/** A customer's pay link: no sign-in, fourteen days, pays the balance through Clover. */
export default async function PayPage({ params }: Props) {
  return <CustomerPay token={(await params).token} />;
}
