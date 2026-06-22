"use client";

import { useState } from "react";
import Link from "next/link";
import type { Skill } from "@/lib/types";

type Tab = "all" | "trending" | "hot";

interface LeaderboardTabsProps {
  skills: Skill[];
  totalInstalls: number;
}

export function LeaderboardTabs({ skills, totalInstalls }: LeaderboardTabsProps) {
  const [activeTab, setActiveTab] = useState<Tab>("all");

  const sorted = [...skills].sort((a, b) => {
    if (activeTab === "all") return b.install_count - a.install_count;
    if (activeTab === "trending") return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    return b.install_count - a.install_count;
  });

  const tabs: { key: Tab; label: string }[] = [
    { key: "all", label: `总排行 (${totalInstalls.toLocaleString()})` },
    { key: "trending", label: "趋势" },
    { key: "hot", label: "热门" },
  ];

  return (
    <div>
      <h2 className="text-xs uppercase tracking-wider text-[var(--text-3)] font-mono font-medium mb-4">Skill 排行榜</h2>

      <div className="flex gap-4 mb-6">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`text-sm font-medium transition-colors pb-1 ${
              activeTab === tab.key
                ? "text-[var(--text-0)] border-b-2 border-[var(--text-0)]"
                : "text-[var(--text-3)] hover:text-[var(--text-2)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="border border-[var(--border)] rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-[var(--bg-muted)] text-[var(--text-3)] text-xs uppercase tracking-wider">
              <th className="text-left px-4 py-3 font-medium w-12">#</th>
              <th className="text-left px-4 py-3 font-medium">Skill</th>
              <th className="text-right px-4 py-3 font-medium">安装量</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((skill, i) => (
              <tr key={skill.id} className="border-t border-[var(--divider)] hover:bg-[var(--bg-hover)] transition-colors">
                <td className={`px-4 py-3.5 font-mono text-sm ${i < 3 ? "text-[var(--accent)] font-bold" : "text-[var(--text-3)]"}`}>
                  {i + 1}
                </td>
                <td className="px-4 py-3.5">
                  <Link href={`/skills/${skill.name}`} className="group">
                    <span className="font-semibold text-[var(--text-0)] group-hover:text-[var(--accent)] transition-colors">
                      {skill.display_name}
                    </span>
                    {(skill.description_zh || skill.description) && (
                      <span className="text-[var(--text-3)] font-light ml-3 hidden md:inline">
                        {(() => { const d = skill.description_zh || skill.description || ""; return d.length > 60 ? d.slice(0, 60) + "..." : d; })()}
                      </span>
                    )}
                  </Link>
                </td>
                <td className="px-4 py-3.5 text-right font-mono text-[var(--text-2)]">
                  {skill.install_count.toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
