import { cn } from "@/lib/utils";

// Chronomètre + coche : une présence relevée. Dessiné à la main, pas de fichier image.
export function LogoMark({ tone = "dark", className }: { tone?: "dark" | "light"; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8 shrink-0", className)}>
      {/* sur fond sombre, un bleu plus clair pour que le carré se détache */}
      <rect width="32" height="32" rx="8" fill={tone === "light" ? "#3b6ca5" : "#24456f"} />
      <rect x="14" y="4.5" width="4" height="2.5" rx="1" fill="#fff" />
      <circle cx="16" cy="17.5" r="9" fill="none" stroke="#fff" strokeWidth="2.2" />
      <path
        d="m11.8 17.8 2.9 2.9 5.6-6"
        fill="none"
        stroke="#2dd4bf"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({ tone = "dark", className }: { tone?: "dark" | "light"; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark tone={tone} />
      <span
        className={cn(
          "text-lg font-semibold tracking-tight",
          tone === "light" ? "text-white" : "text-brand-900",
        )}
      >
        Pointage<span className={tone === "light" ? "text-teal-300" : "text-teal-600"}>AI</span>
      </span>
    </span>
  );
}
