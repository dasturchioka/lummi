import * as DialogPrimitive from '@radix-ui/react-dialog';
import PanelNotFound from '../../../not-found';

export default function OrderModalNotFound() {
  return (
    <div className="overflow-y-auto p-6">
      <DialogPrimitive.Title className="sr-only">404</DialogPrimitive.Title>
      <PanelNotFound />
    </div>
  );
}
