import { OrderModal } from '@/components/orders/order-modal';

export default async function OrderModalLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ number: string }>;
}) {
  return <OrderModal number={(await params).number}>{children}</OrderModal>;
}
