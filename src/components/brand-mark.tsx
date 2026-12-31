import { cn } from "@/lib/utils";

/** Símbolo do Coach Finance BR: metade branca (o que entra) e metade verde (o que sai). */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className={cn("shrink-0", className)}>
      <rect width="100" height="100" rx="23" className="fill-brand-tile" />
      <g fill="none" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round">
        <path className="stroke-brand-in" d="M69 27H42.5a11.5 11.5 0 0 0 0 23H50M50 27V14" />
        <path className="stroke-brand-out" d="M50 50h7.5a11.5 11.5 0 0 1 0 23H31M50 73v13" />
      </g>
    </svg>
  );
}
