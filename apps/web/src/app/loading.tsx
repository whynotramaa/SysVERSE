import { Skeleton } from '@/components/kit';

export default function Loading() {
  return (
    <main className="ss-page" aria-busy="true" aria-live="polite">
      <div className="ss-skel-stack">
        <Skeleton width={260} height={34} />
        <Skeleton width={520} height={16} />
        <div className="ss-skel-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} height={120} />
          ))}
        </div>
      </div>
    </main>
  );
}
