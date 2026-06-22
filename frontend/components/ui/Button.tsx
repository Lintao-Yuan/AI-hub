import { type ButtonHTMLAttributes, forwardRef } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "ghost" | "outline" | "danger";
  size?: "sm" | "md" | "lg";
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "primary", size = "md", className = "", children, ...props }, ref) => {
    const base = "inline-flex items-center justify-center font-medium font-body rounded-lg transition-all";
    const sizes = {
      sm: "text-xs px-3 py-1.5",
      md: "text-sm px-4 py-2",
      lg: "text-base px-6 py-2.5",
    };
    const variants = {
      primary: "bg-[var(--accent)] text-[var(--accent-text)] hover:opacity-90",
      ghost: "bg-transparent text-[var(--text-1)] hover:bg-[var(--bg-hover)]",
      outline: "border border-[var(--border)] text-[var(--text-1)] hover:border-[var(--text-3)] bg-transparent",
      danger: "bg-red-600 text-white hover:bg-red-700",
    };

    return (
      <button ref={ref} className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props}>
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";
