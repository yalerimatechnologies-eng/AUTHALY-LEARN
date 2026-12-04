import React from 'react';
import { LucideIcon, Inbox } from 'lucide-react';

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description: string;
  actionText?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon = Inbox,
  title,
  description,
  actionText,
  onAction,
}) => {
  return (
    <div className="rounded-3xl border border-dashed border-silver-300 bg-white/50 p-8 sm:p-12 text-center flex flex-col items-center justify-center">
      <div className="flex items-center justify-center h-12 w-12 rounded-2xl bg-silver-100 text-charcoal-600 mb-3">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="text-sm font-bold text-charcoal-950 mb-1">{title}</h3>
      <p className="text-xs text-charcoal-600 max-w-sm mb-4 leading-relaxed">{description}</p>
      {actionText && onAction && (
        <button
          onClick={onAction}
          className="inline-flex items-center gap-1.5 rounded-xl bg-charcoal-950 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-charcoal-900 transition active:scale-[0.98]"
        >
          {actionText}
        </button>
      )}
    </div>
  );
};
