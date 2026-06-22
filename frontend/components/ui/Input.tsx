import { type InputHTMLAttributes, forwardRef } from "react";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className = "", ...props }, ref) => {
    return (
      <input
        ref={ref}
        className={`w-full h-12 rounded-[10px] bg-[var(--bg-surface)] border border-[var(--border)] px-4 text-[15px] text-[var(--text-1)] font-body placeholder:text-[var(--text-3)] placeholder:font-light outline-none focus:border-[var(--accent)] focus:ring-[3px] focus:ring-[var(--accent-soft)] transition-all ${className}`}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";
