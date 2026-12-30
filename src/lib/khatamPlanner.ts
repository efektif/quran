import {
  ayahToNumber,
  numberToAyah,
  type AyahPosition,
} from "../../vendor/@efektif/sync/conflict/quran";
import { canonicalJson } from "../../vendor/@efektif/sync/json";
import { JUZ_START_PAGES, PAGE_FIRST_AYAH } from "../data/mushaf-pages";

/*
 * A reading target in mushaf pages. Separate from `khatams` (the ayat actually
 * seen): the plan counts pages in order. Days are local "YYYY-MM-DD" keys.
 */

export const TOTAL_PAGES = PAGE_FIRST_AYAH.length;
export const MAX_TARGET_DAYS = 730;

export interface KhatamPlan {
  id: string;
  title: string;
  targetDays: number;
  /** Moves forward by the paused days on resume. */
  startDate: string;
  /** First page of the plan. */
  startPage: number;
  /** Last page read; `startPage - 1` before anything was read. */
  currentPage: number;
  /** Day → pages read that day. */
  dailyLog: Record<string, number>;
  pausedOn: string | null;
  /** Stays as a marker after removal, so another device cannot bring it back. */
  deleted: boolean;
  createdAt: number;
  /** Last change of the target itself (not of the progress). */
  updatedAt: number;
  /** Raised when progress is corrected downwards, so merging does not undo it. */
  revision: number;
}

export const PLAN_PRESETS = [
  { days: 30, label: "30 Hari", note: "Ramadan" },
  { days: 60, label: "60 Hari", note: null },
  { days: 90, label: "90 Hari", note: null },
] as const;

// --- Days ------------------------------------------------------------------

export const dayKey = (date: Date = new Date()): string => date.toLocaleDateString("en-CA");

const dayNumber = (day: string): number => {
  const [year, month, date] = day.split("-").map(Number);
  return Date.UTC(year, month - 1, date) / 86_400_000;
};

export const addDays = (day: string, days: number): string =>
  new Date((dayNumber(day) + days) * 86_400_000).toISOString().slice(0, 10);

const daysBetween = (from: string, to: string): number => dayNumber(to) - dayNumber(from);

// --- Pages -----------------------------------------------------------------

export function pageOfAyah(position: AyahPosition): number {
  const ayah = ayahToNumber(position);
  let low = 0;
  let high = TOTAL_PAGES - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (PAGE_FIRST_AYAH[middle] <= ayah) low = middle;
    else high = middle - 1;
  }
  return low + 1;
}

export const pageStart = (page: number): AyahPosition => numberToAyah(PAGE_FIRST_AYAH[page - 1]);

export const juzOfPage = (page: number): number =>
  JUZ_START_PAGES.filter((start) => start <= page).length;

export const juzEndPage = (juz: number): number =>
  juz >= JUZ_START_PAGES.length ? TOTAL_PAGES : JUZ_START_PAGES[juz] - 1;

// --- Changing a plan -------------------------------------------------------

export interface NewPlanInput {
  targetDays: number;
  today: string;
  now: number;
  title?: string;
  startPage?: number;
  id?: string;
  /** The plan being replaced: the new one must win over it on every device. */
  previous?: KhatamPlan | null;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(Math.trunc(value) || min, min), max);

export function createPlan({
  targetDays,
  today,
  now,
  title,
  startPage = 1,
  id,
  previous,
}: NewPlanInput): KhatamPlan {
  const days = clamp(targetDays, 1, MAX_TARGET_DAYS);
  const first = clamp(startPage, 1, TOTAL_PAGES);
  const createdAt = Math.max(now, (previous?.createdAt ?? 0) + 1);
  return {
    id: id ?? `${createdAt.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    title: title?.trim() || `Khatam ${days} hari`,
    targetDays: days,
    startDate: today,
    startPage: first,
    currentPage: first - 1,
    dailyLog: {},
    pausedOn: null,
    deleted: false,
    createdAt,
    updatedAt: createdAt,
    revision: 0,
  };
}

/** Later than the edit it replaces, even if that came from a clock running ahead. */
const touched = (plan: KhatamPlan, now: number): number => Math.max(now, plan.updatedAt + 1);

export function updatePlan(
  plan: KhatamPlan,
  changes: { targetDays?: number; title?: string },
  now: number,
): KhatamPlan {
  const targetDays = clamp(changes.targetDays ?? plan.targetDays, 1, MAX_TARGET_DAYS);
  // A title nobody chose follows the target.
  const automatic = plan.title === `Khatam ${plan.targetDays} hari`;
  const title = changes.title?.trim() || (automatic ? `Khatam ${targetDays} hari` : plan.title);
  return { ...plan, targetDays, title, updatedAt: touched(plan, now) };
}

export const pausePlan = (plan: KhatamPlan, today: string, now: number): KhatamPlan =>
  plan.pausedOn ? plan : { ...plan, pausedOn: today, updatedAt: touched(plan, now) };

export function resumePlan(plan: KhatamPlan, today: string, now: number): KhatamPlan {
  if (!plan.pausedOn) return plan;
  const paused = Math.max(0, daysBetween(plan.pausedOn, today));
  return {
    ...plan,
    startDate: addDays(plan.startDate, paused),
    pausedOn: null,
    updatedAt: touched(plan, now),
  };
}

/** The same target from today, with no progress. */
export const resetPlan = (plan: KhatamPlan, today: string, now: number): KhatamPlan =>
  createPlan({
    targetDays: plan.targetDays,
    title: plan.title,
    startPage: plan.startPage,
    today,
    now,
    previous: plan,
  });

export const removePlan = (plan: KhatamPlan, now: number): KhatamPlan => ({
  ...plan,
  deleted: true,
  updatedAt: touched(plan, now),
});

/** Marks everything up to `page` as read. Never lowers progress. */
export function recordUpTo(plan: KhatamPlan, page: number, today: string): KhatamPlan {
  const target = Math.min(Math.trunc(page), TOTAL_PAGES);
  if (plan.pausedOn || plan.deleted || !(target > plan.currentPage)) return plan;
  return {
    ...plan,
    currentPage: target,
    dailyLog: {
      ...plan.dailyLog,
      [today]: (plan.dailyLog[today] ?? 0) + target - plan.currentPage,
    },
  };
}

/** The reader's own "I am at page N", which may also undo a mistaken tap. */
export function setCurrentPage(plan: KhatamPlan, page: number, today: string): KhatamPlan {
  const target = clamp(page, plan.startPage - 1, TOTAL_PAGES);
  if (target >= plan.currentPage) return recordUpTo(plan, target, today);
  if (plan.pausedOn || plan.deleted) return plan;
  // Take the pages back from the latest days first.
  let excess = plan.currentPage - target;
  const dailyLog = { ...plan.dailyLog };
  for (const day of Object.keys(dailyLog).sort((a, b) => b.localeCompare(a))) {
    const taken = Math.min(excess, dailyLog[day]);
    excess -= taken;
    if (dailyLog[day] === taken) delete dailyLog[day];
    else dailyLog[day] -= taken;
  }
  return { ...plan, currentPage: target, dailyLog, revision: plan.revision + 1 };
}

/**
 * The reader moved from one ayah to another. Counts a page only when they read
 * on from the next unread page to the one after it, so opening a surah from
 * search or a bookmark never marks anything.
 */
export function advanceByReading(
  plan: KhatamPlan,
  from: AyahPosition,
  to: AyahPosition,
  today: string,
): KhatamPlan {
  const next = plan.currentPage + 1;
  if (pageOfAyah(from) !== next || pageOfAyah(to) !== next + 1) return plan;
  return recordUpTo(plan, next, today);
}

// --- Reading a plan --------------------------------------------------------

export type PlanStatus = "on-track" | "ahead" | "behind";

export interface PlanSummary {
  totalPages: number;
  pagesRead: number;
  remainingPages: number;
  percentComplete: number;
  complete: boolean;
  paused: boolean;
  /** 1-based day of the plan; can pass `targetDays`. */
  day: number;
  /** ceil(plan pages / targetDays): the pace the plan started with. */
  baselinePagesPerDay: number;
  /** Today's target: what was left this morning, spread over the days left. */
  pagesPerDay: number;
  todayPagesRead: number;
  todayTargetPage: number;
  isTodayComplete: boolean;
  /** Page the original pace reaches by the end of today. */
  expectedPageByToday: number;
  status: PlanStatus;
  /** Pages ahead or behind; 0 when on track. */
  statusPages: number;
  estimatedFinishDate: string;
  currentStreakDays: number;
}

export function currentStreakDays(dailyLog: Record<string, number>, today: string): number {
  // Not having read yet today does not break yesterday's streak.
  let day = dailyLog[today] > 0 ? today : addDays(today, -1);
  let streak = 0;
  while (dailyLog[day] > 0) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

export function summarizePlan(plan: KhatamPlan, today: string): PlanSummary {
  const asOf = plan.pausedOn ?? today;
  const elapsed = Math.max(0, daysBetween(plan.startDate, asOf));
  const totalPages = TOTAL_PAGES - plan.startPage + 1;
  const pagesRead = plan.currentPage - plan.startPage + 1;
  const remainingPages = totalPages - pagesRead;
  const complete = remainingPages === 0;
  const todayPagesRead = plan.dailyLog[today] ?? 0;

  const morningPage = Math.max(plan.currentPage - todayPagesRead, plan.startPage - 1);
  const daysLeft = Math.max(1, plan.targetDays - elapsed);
  const pagesPerDay = Math.ceil((TOTAL_PAGES - morningPage) / daysLeft);
  const todayTargetPage = Math.min(TOTAL_PAGES, morningPage + pagesPerDay);

  const expected = (days: number) =>
    plan.startPage - 1 + Math.min(totalPages, Math.ceil((totalPages * days) / plan.targetDays));
  const expectedPageByToday = expected(elapsed + 1);
  // Behind only for days that are over; ahead only beyond today's share.
  const behind = expected(elapsed) - plan.currentPage;
  const ahead = plan.currentPage - expectedPageByToday;
  const status: PlanStatus = behind > 0 ? "behind" : ahead > 0 ? "ahead" : "on-track";

  const isTodayComplete = complete || plan.currentPage >= todayTargetPage;
  // Pace of finished days only: a day still being read says nothing about speed.
  const paceDays = elapsed + (isTodayComplete ? 1 : 0);
  const pacePages = isTodayComplete ? pagesRead : morningPage - plan.startPage + 1;
  const pace = paceDays > 0 && pacePages > 0 ? pacePages / paceDays : totalPages / plan.targetDays;
  const daysNeeded = Math.ceil(remainingPages / pace - 1e-9);
  const lastReadDay = Object.keys(plan.dailyLog).sort().at(-1);

  return {
    totalPages,
    pagesRead,
    remainingPages,
    percentComplete: Math.floor((pagesRead / totalPages) * 100),
    complete,
    paused: plan.pausedOn !== null,
    day: elapsed + 1,
    baselinePagesPerDay: Math.ceil(totalPages / plan.targetDays),
    pagesPerDay: complete ? 0 : pagesPerDay,
    todayPagesRead,
    todayTargetPage,
    isTodayComplete,
    expectedPageByToday,
    status,
    statusPages: status === "behind" ? behind : status === "ahead" ? ahead : 0,
    estimatedFinishDate: complete
      ? (lastReadDay ?? today)
      : addDays(today, isTodayComplete ? daysNeeded : daysNeeded - 1),
    currentStreakDays: currentStreakDays(plan.dailyLog, today),
  };
}

// --- Saved and synced values -----------------------------------------------

const isDay = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isInt = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const isStamp = (value: unknown) => isInt(value, 0, Number.MAX_SAFE_INTEGER);

export function isKhatamPlan(value: unknown): value is KhatamPlan {
  if (typeof value !== "object" || value === null) return false;
  const plan = value as Record<keyof KhatamPlan, unknown>;
  return (
    typeof plan.id === "string" &&
    plan.id !== "" &&
    typeof plan.title === "string" &&
    isInt(plan.targetDays, 1, MAX_TARGET_DAYS) &&
    isDay(plan.startDate) &&
    isInt(plan.startPage, 1, TOTAL_PAGES) &&
    isInt(plan.currentPage, plan.startPage - 1, TOTAL_PAGES) &&
    typeof plan.dailyLog === "object" &&
    plan.dailyLog !== null &&
    Object.entries(plan.dailyLog).every(
      ([day, pages]) => isDay(day) && isInt(pages, 1, TOTAL_PAGES),
    ) &&
    (plan.pausedOn === null || isDay(plan.pausedOn)) &&
    typeof plan.deleted === "boolean" &&
    isStamp(plan.createdAt) &&
    isStamp(plan.updatedAt) &&
    isStamp(plan.revision)
  );
}

/**
 * Two devices' copies of the plan, the same whichever is first. A newer plan
 * replaces an older one; within one plan progress only grows (short of a
 * correction) and the latest edit of the target wins.
 */
export function mergePlans(a: KhatamPlan | null, b: KhatamPlan | null): KhatamPlan | null {
  if (a === null || b === null) return a ?? b;
  if (a.id !== b.id) {
    return (a.createdAt - b.createdAt || a.id.localeCompare(b.id)) > 0 ? a : b;
  }
  const order = a.updatedAt - b.updatedAt || canonicalJson(a).localeCompare(canonicalJson(b));
  const target = order >= 0 ? a : b;
  let progress: Pick<KhatamPlan, "currentPage" | "dailyLog" | "revision">;
  if (a.revision !== b.revision) {
    progress = a.revision > b.revision ? a : b;
  } else {
    const dailyLog = { ...a.dailyLog };
    for (const [day, pages] of Object.entries(b.dailyLog)) {
      dailyLog[day] = Math.max(dailyLog[day] ?? 0, pages);
    }
    progress = {
      currentPage: Math.max(a.currentPage, b.currentPage),
      dailyLog,
      revision: a.revision,
    };
  }
  return {
    ...target,
    currentPage: progress.currentPage,
    dailyLog: progress.dailyLog,
    revision: progress.revision,
    deleted: a.deleted || b.deleted,
  };
}
