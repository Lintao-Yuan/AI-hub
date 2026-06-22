"use client";

import { useState } from "react";

const INVITE_URL =
  "https://applink.feishu.cn/client/chat/chatter/add_by_link?link_token=b28jfdc1-40bf-48b1-822e-371bd90facd0";

export function FeedbackGroupButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* 浮动入口按钮 */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-6 right-6 z-40 h-12 px-5 rounded-full bg-[var(--accent)] text-white text-sm font-medium shadow-lg hover:bg-[var(--accent-hover)] hover:shadow-xl transition-all flex items-center gap-2 group"
        aria-label="加入反馈群"
      >
        <span className="text-base">💬</span>
        <span>反馈群</span>
      </button>

      {/* Modal */}
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="bg-[var(--bg-surface)] rounded-2xl shadow-2xl max-w-md w-full p-6 relative"
            onClick={(e) => e.stopPropagation()}
          >
            {/* close X */}
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute top-4 right-4 w-8 h-8 rounded-full hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-2)] text-lg"
              aria-label="关闭"
            >
              ×
            </button>

            <h2 className="text-lg font-semibold text-[var(--text-0)] mb-1">
              HCT Hub BBS
            </h2>
            <p className="text-sm text-[var(--text-2)] mb-5">用户反馈群</p>

            <div className="flex flex-col items-center mb-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/hct-hub-bbs-qr.png"
                alt="HCT Hub BBS 群二维码"
                className="w-[220px] h-auto rounded-xl"
              />
              <p className="text-xs text-[var(--text-3)] mt-3">
                飞书扫码加入(仅企业内部成员)
              </p>
            </div>

            <a
              href={INVITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-full h-11 rounded-lg bg-[var(--accent)] text-white text-sm font-medium hover:bg-[var(--accent-hover)] transition-colors flex items-center justify-center gap-2"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M3 5h18v14H3V5zm2 2v10h14V7H5zm2 2h10v2H7V9zm0 4h7v2H7v-2z" />
              </svg>
              在飞书中打开 / 一键加入
            </a>
          </div>
        </div>
      )}
    </>
  );
}
