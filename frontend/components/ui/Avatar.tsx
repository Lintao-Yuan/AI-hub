interface AvatarProps {
  src: string | null;
  name: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const sizeMap = { sm: 32, md: 48, lg: 96 };
const textMap = { sm: "text-xs", md: "text-sm", lg: "text-2xl" };

export function Avatar({ src, name, size = "md", className = "" }: AvatarProps) {
  const px = sizeMap[size];
  const initial = name.charAt(0);

  if (src) {
    return (
      <img
        src={src}
        alt={name}
        width={px}
        height={px}
        className={`rounded-full object-cover flex-shrink-0 ${className}`}
        style={{ width: px, height: px }}
      />
    );
  }

  return (
    <div
      className={`rounded-full bg-[var(--bg-subtle)] flex items-center justify-center flex-shrink-0 font-medium text-[var(--text-2)] ${textMap[size]} ${className}`}
      style={{ width: px, height: px }}
    >
      {initial}
    </div>
  );
}
