import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface CollapsibleSectionProps {
  id?: string;
  title: string;
  subtitle?: string;
  summaryText?: string;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  /** Optional controlled open state (e.g. auto-opened by QuickJumpBar) */
  open?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  headerAction?: React.ReactNode;
  testId?: string;
  children: React.ReactNode;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  id,
  title,
  subtitle,
  summaryText,
  icon,
  defaultOpen = true,
  open: controlledOpen,
  onToggle,
  headerAction,
  testId,
  children,
}) => {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const handleToggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) {
      setInternalOpen(next);
    }
    onToggle?.(next);
  };

  return (
    <section
      id={id}
      data-testid={testId}
      className="scroll-mt-28 rounded-xl border border-slate-800 bg-[#0F1624] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 px-4 py-3.5 sm:px-6">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={handleToggle}
          className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          {icon && <span className="shrink-0">{icon}</span>}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 className="truncate text-sm font-semibold text-slate-100 sm:text-base">
                {title}
              </h2>
              {summaryText && (
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {summaryText}
                </span>
              )}
            </div>
            {subtitle && (
              <p className="mt-0.5 line-clamp-1 text-xs text-slate-400">
                {subtitle}
              </p>
            )}
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-sky-400' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {headerAction && (
          <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
            {headerAction}
          </div>
        )}
      </div>

      {isOpen && (
        <div className="border-t border-slate-800/80 px-4 pb-5 pt-4 sm:px-6 sm:pb-6">
          {children}
        </div>
      )}
    </section>
  );
};

export interface QuickJumpItem {
  id: string;
  label: string;
  count?: number | string;
}

interface QuickJumpBarProps {
  ariaLabel: string;
  items: readonly QuickJumpItem[];
  activeId?: string;
  onSelect: (id: string) => void;
}

export const QuickJumpBar: React.FC<QuickJumpBarProps> = ({
  ariaLabel,
  items,
  activeId,
  onSelect,
}) => {
  return (
    <nav
      aria-label={ariaLabel}
      className="sticky top-[52px] z-20 -mx-4 border-b border-slate-800/80 bg-[#090D16]/95 px-4 py-2 backdrop-blur-sm lg:top-14 lg:-mx-8 lg:px-8"
    >
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((item) => {
          const active = activeId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'border-sky-500/70 bg-sky-500/15 text-sky-300'
                  : 'border-slate-800 bg-[#0F1624] text-slate-300 hover:border-slate-700 hover:text-white'
              }`}
            >
              <span>{item.label}</span>
              {item.count !== undefined && (
                <span className="font-mono text-[10px] tabular-nums text-slate-400">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
};
