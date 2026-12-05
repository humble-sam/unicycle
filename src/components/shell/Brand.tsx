import { useId } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <Link to="/" className={cn("group inline-flex items-center gap-2.5 rounded-full", className)} aria-label="Unicycle home">
      <img src="/unicycle-logo.svg?v=2" alt="" width={32} height={32} className="h-8 w-8 rounded-xl shadow-sm transition-transform duration-300 group-hover:rotate-[-8deg]" />
      {!compact && <span className="text-lg font-semibold tracking-tight">Unicycle</span>}
    </Link>
  );
}

/**
 * Original cloud illustration (inline SVG). Layered soft shapes with a gentle gradient; colours come from tokens,
 * so the same art works for the day sky and the night sky.
 */
export function Cloud({ className, opacity = 1 }: { className?: string; opacity?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 400 140" className={className} aria-hidden="true" focusable="false" style={{ opacity }}>
      <defs>
        <linearGradient id={`cloud-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="hsl(var(--cloud))" stopOpacity="1" />
          <stop offset="100%" stopColor="hsl(var(--cloud))" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#cloud-${id})`}
        d="M40 120c-22 0-36-14-36-30 0-18 16-31 34-30 4-24 26-40 50-36 10-22 34-34 58-28 18 4 30 16 36 30 10-10 26-14 40-10 20 6 32 24 30 42 20-4 42 6 50 26 4 10 4 22-2 36-60 10-260 10-320 0-8-1-16-4-20-6z"
      />
    </svg>
  );
}

/** Field of drifting clouds for hero/footers. Respects prefers-reduced-motion via CSS. */
export function CloudField({ className, dense }: { className?: string; dense?: boolean }) {
  return (
    <div className={cn("pointer-events-none absolute inset-0 overflow-hidden", className)} aria-hidden="true">
      <div className="animate-drift-slow absolute left-0 top-[12%] flex w-[200%]">
        {[0, 1].map((k) => (
          <div key={k} className="flex w-1/2 justify-around">
            <Cloud className="w-[26rem] max-w-none" opacity={0.9} />
            <Cloud className="mt-16 w-[18rem] max-w-none" opacity={0.7} />
            {dense && <Cloud className="mt-4 w-[22rem] max-w-none" opacity={0.6} />}
          </div>
        ))}
      </div>
      <div className="animate-drift absolute left-0 top-[48%] flex w-[200%]">
        {[0, 1].map((k) => (
          <div key={k} className="flex w-1/2 justify-around">
            <Cloud className="mt-6 w-[16rem] max-w-none" opacity={0.6} />
            <Cloud className="w-[30rem] max-w-none" opacity={0.85} />
            <Cloud className="mt-10 w-[14rem] max-w-none" opacity={0.5} />
          </div>
        ))}
      </div>
      {/* Night-sky stars (visible in dark mode only) */}
      <div className="absolute inset-0 hidden dark:block" style={{ backgroundImage: "radial-gradient(1px 1px at 20% 30%, hsl(0 0% 100% / 0.7), transparent), radial-gradient(1px 1px at 70% 20%, hsl(0 0% 100% / 0.6), transparent), radial-gradient(1.5px 1.5px at 40% 70%, hsl(0 0% 100% / 0.5), transparent), radial-gradient(1px 1px at 85% 60%, hsl(0 0% 100% / 0.6), transparent), radial-gradient(1px 1px at 10% 80%, hsl(0 0% 100% / 0.4), transparent)", backgroundSize: "600px 400px" }} />
    </div>
  );
}
