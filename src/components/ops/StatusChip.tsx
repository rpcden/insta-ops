import { Chip } from "@/components/ops/Chip";
import { statusTone } from "@/lib/ops";
import { cn } from "@/lib/utils";

export function StatusChip({
  name,
  slug,
  color,
  className,
}: {
  name: string;
  slug?: string | null;
  color?: string | null;
  className?: string;
}) {
  if (color && /^#[0-9A-Fa-f]{6}$/.test(color)) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold",
          className,
        )}
        style={{
          borderColor: color,
          color,
          backgroundColor: `${color}22`,
        }}
      >
        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
        {name}
      </span>
    );
  }
  return (
    <Chip tone={statusTone(slug)} {...(className ? { className } : {})}>
      {name}
    </Chip>
  );
}
