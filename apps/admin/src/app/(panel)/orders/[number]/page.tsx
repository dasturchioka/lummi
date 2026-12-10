import { loadOrder } from '@/components/orders/load-order';

export default async function OrderNumberPage({ params }: { params: Promise<{ number: string }> }) {
  return loadOrder((await params).number);
}
