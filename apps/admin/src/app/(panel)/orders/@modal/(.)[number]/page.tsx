import { loadOrder } from '@/components/orders/load-order';

export default async function OrderModalPage({ params }: { params: Promise<{ number: string }> }) {
  return loadOrder((await params).number, true);
}
