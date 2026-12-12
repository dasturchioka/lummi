'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import PanelError from '../../../error';

/** A failed load stays inside the popup: the board behind is not replaced. */
export default function OrderModalError(props: { error: Error; reset: () => void }) {
  return (
    <div className="overflow-y-auto p-6">
      <DialogPrimitive.Title className="sr-only">!</DialogPrimitive.Title>
      <PanelError {...props} />
    </div>
  );
}
