import type { ActivityDay, ActivitySummary } from "../lib/reviewActivity";

const formatter = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("id-ID", { ...options, timeZone: "UTC" });
const WEEKDAY = formatter({ weekday: "short" });
const FULL_DAY = formatter({ weekday: "long", day: "numeric", month: "long" });
const atUtc = (day: string) => new Date(`${day}T00:00:00Z`);

const dayLabel = ({ date, done, isToday }: ActivityDay) =>
  `${isToday ? "Hari ini, " : ""}${FULL_DAY.format(atUtc(date))}: ${done ? "sudah" : "belum"} Murajaah`;

/** A tick on a filled circle, or an empty ring: readable without colour. */
function Dot({ done, size }: { done: boolean; size: string }) {
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full border leading-none font-bold ${size} ${
        done ? "border-primary bg-primary text-on-primary" : "border-muted"
      }`}
    >
      {done ? "✓" : ""}
    </span>
  );
}

/**
 * This device's Murajaah streak and last seven days. `compact` fits inside the
 * home card's link, so its dots read as one short image there.
 */
export function ReviewStreak({
  activity: { streak, week },
  compact = false,
}: {
  activity: ActivitySummary;
  compact?: boolean;
}) {
  const count = (
    <span className="block text-xs leading-4">
      <span className="block font-bold text-text tabular-nums">Beruntun {streak} hari</span>
      <span className="block text-muted">di perangkat ini</span>
    </span>
  );

  if (compact) {
    return (
      <span className="mt-1 flex items-center justify-between gap-3 border-t border-border pt-1">
        {count}
        <span
          role="img"
          aria-label={`Murajaah ${week.filter((day) => day.done).length} dari 7 hari terakhir, hari ini ${week.at(-1)?.done ? "sudah" : "belum"}`}
          className="flex items-center gap-1"
        >
          {week.map((day) => (
            <span
              key={day.date}
              className={`border-b-2 pb-0.5 ${day.isToday ? "border-text" : "border-transparent"}`}
            >
              <Dot done={day.done} size="size-3 text-[8px]" />
            </span>
          ))}
        </span>
      </span>
    );
  }

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p>{count}</p>
      <ol aria-label="7 hari terakhir" className="flex gap-1">
        {week.map((day) => (
          <li key={day.date} className="flex w-7 flex-col items-center gap-1">
            <Dot done={day.done} size="size-5 text-xs" />
            <span
              aria-hidden
              className={`text-[0.6875rem] leading-4 ${day.isToday ? "font-bold text-text underline underline-offset-2" : "text-muted"}`}
            >
              {WEEKDAY.format(atUtc(day.date))}
            </span>
            <span className="sr-only">{dayLabel(day)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
