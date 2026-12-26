import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ icon, title, description, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div className="bg-white border border-[#E7E4DC] rounded-2xl px-8 py-14 text-center flex flex-col items-center justify-center max-w-2xl mx-auto">
      <div className="w-12 h-12 rounded-xl bg-[#F4F2ED] text-[#5B46E8] flex items-center justify-center mb-5">
        {icon}
      </div>
      <h3 className="text-lg font-semibold text-[#141624] mb-2">{title}</h3>
      <p className="text-sm text-[#4D5366] leading-relaxed max-w-md mb-6">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-gradient-brand rounded-xl hover:opacity-95 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>{actionLabel}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
