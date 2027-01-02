import type { ReactNode } from 'react';

export interface SubNavItem<T extends string> {
  id: T;
  label: string;
  badge?: string | number;
  icon?: ReactNode;
}

interface SectionSubNavProps<T extends string> {
  items: Array<SubNavItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
}

export function SectionSubNav<T extends string>({
  items,
  activeId,
  onChange,
  ariaLabel = 'Section navigation',
}: SectionSubNavProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-[#11121A] border border-white/8"
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
              active
                ? 'bg-violet-600 text-white font-semibold shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge !== undefined && item.badge !== '' && (
              <span
                className={`font-mono-tabular text-[10px] px-1.5 py-0.5 rounded-md ${
                  active ? 'bg-white/20 text-white' : 'bg-white/6 text-slate-300'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
