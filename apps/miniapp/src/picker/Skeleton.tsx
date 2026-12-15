import { Skeleton } from '../ui/Skeleton';

/** Three card-shaped placeholders under the calm loading line, so the result lands without a jump. */
export function PickerResultSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex gap-3.5 rounded-card bg-card p-3.5">
          <Skeleton className="aspect-[3/4] w-[84px] shrink-0" rounded="thumb" />
          <div className="flex-1 space-y-2.5 pt-1">
            <Skeleton className="h-2.5 w-28" rounded="pill" />
            <Skeleton className="h-4 w-36" rounded="pill" />
            <Skeleton className="h-3 w-24" rounded="pill" />
          </div>
        </div>
      ))}
    </div>
  );
}
