import React from 'react';

export const MetricsSkeleton: React.FC = () => {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="rounded-2xl bg-white p-4 border border-silver-200 space-y-2">
          <div className="h-3 w-20 rounded bg-silver-200 authaly-shimmer" />
          <div className="h-7 w-14 rounded bg-silver-300 authaly-shimmer" />
        </div>
      ))}
    </div>
  );
};

export const VaultItemSkeleton: React.FC = () => {
  return (
    <div className="space-y-3">
      {[1, 2, 3].map((i) => (
        <div
          key={i}
          className="flex items-center justify-between p-3.5 rounded-2xl bg-white border border-silver-200"
        >
          <div className="flex items-center gap-3 w-full max-w-md">
            <div className="h-9 w-9 rounded-xl bg-silver-200 authaly-shimmer shrink-0" />
            <div className="space-y-1.5 w-full">
              <div className="h-3.5 w-4/5 rounded bg-silver-200 authaly-shimmer" />
              <div className="h-2.5 w-1/3 rounded bg-silver-100 authaly-shimmer" />
            </div>
          </div>
          <div className="h-6 w-16 rounded-md bg-silver-100 authaly-shimmer shrink-0" />
        </div>
      ))}
    </div>
  );
};

export const RowsSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div role="status" aria-label="Loading" className="space-y-3 p-3">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="flex items-center gap-3">
        <div className="authaly-skeleton h-10 w-10 shrink-0 rounded-full" />
        <div className="flex-1 space-y-2">
          <div className="authaly-skeleton h-3 w-2/3 rounded" />
          <div className="authaly-skeleton h-3 w-1/3 rounded" />
        </div>
      </div>
    ))}
  </div>
);
