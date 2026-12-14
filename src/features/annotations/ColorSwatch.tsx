import { cn } from "@/lib/utils";

type Props = {
  color: string;
  selected: boolean;
  onSelect: () => void;
  /** Tailwind size class, for example `size-3.5`. */
  size: string;
  /** Kept out of keyboard order while its group is hidden. */
  hidden?: boolean;
};

/** A round button showing one color to pick. */
export function ColorSwatch({ color, selected, onSelect, size, hidden }: Props) {
  return (
    <button
      type="button"
      aria-label={`色 ${color}`}
      aria-pressed={selected}
      className={cn(
        "ring-offset-background rounded-full ring-offset-1",
        size,
        selected ? "ring-foreground ring-2" : "ring-1 ring-black/20",
      )}
      style={{ background: color }}
      tabIndex={hidden ? -1 : undefined}
      onClick={onSelect}
    />
  );
}
