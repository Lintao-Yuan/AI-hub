"use client";

interface CategoryTabsProps {
  categories: string[];
  active: string;
  onChange: (cat: string) => void;
}

export function CategoryTabs({ categories, active, onChange }: CategoryTabsProps) {
  return (
    <div className="flex gap-2 mb-6 overflow-x-auto pb-1">
      {categories.map((cat) => (
        <button
          key={cat}
          onClick={() => onChange(cat)}
          className={`px-4 py-2 rounded-lg text-[13px] font-medium whitespace-nowrap transition-all ${
            active === cat
              ? "bg-[var(--accent)] text-[var(--accent-text)]"
              : "bg-[var(--bg-muted)] text-[var(--text-2)] hover:text-[var(--text-1)] hover:bg-[var(--bg-subtle)]"
          }`}
        >
          {cat}
        </button>
      ))}
    </div>
  );
}
