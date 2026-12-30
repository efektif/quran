"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

import { SURAH_INDEX } from "../data/surah-index";
import {
  createPlan,
  dayKey,
  juzEndPage,
  juzOfPage,
  MAX_TARGET_DAYS,
  pageStart,
  pausePlan,
  PLAN_PRESETS,
  recordUpTo,
  removePlan,
  resetPlan,
  resumePlan,
  setCurrentPage,
  summarizePlan,
  TOTAL_PAGES,
  updatePlan,
  type KhatamPlan,
  type PlanSummary,
} from "../lib/khatamPlanner";
import { surahHref } from "../lib/spotlight";
import { useHasHydrated, useQuranStore } from "../lib/store";
import {
  ConfirmButton,
  Field,
  inputClass,
  primaryButton,
  secondaryButton,
  Section,
} from "./sync/ui";

const DATE_FORMAT = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const formatDay = (day: string) => DATE_FORMAT.format(new Date(`${day}T00:00:00Z`));

export function KhatamClient() {
  const hydrated = useHasHydrated();
  const plan = useQuranStore((state) => state.khatamPlan);
  const today = useToday();

  return (
    // Tall before the saved plan is read, so the footer does not jump.
    <div className="min-h-dvh py-5">
      <h1 className="font-display text-2xl font-bold text-text">Khatam Planner</h1>
      <p className="mt-1 mb-4 text-sm leading-6 text-muted">
        Satu target, sedikit demi sedikit setiap hari.
      </p>
      {hydrated && today ? (
        plan && !plan.deleted ? (
          <ActivePlan key={plan.id} plan={plan} today={today} />
        ) : (
          <Setup previous={plan} today={today} />
        )
      ) : null}
    </div>
  );
}

/** The local day, refreshed when the tab is looked at again after midnight. */
function useToday(): string | null {
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    const update = () => setToday(dayKey());
    update();
    const timer = setInterval(update, 60_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return today;
}

function Setup({ previous, today }: { previous: KhatamPlan | null; today: string }) {
  const setPlan = useQuranStore((state) => state.setKhatamPlan);
  const [choice, setChoice] = useState<number | "custom">(30);
  const [custom, setCustom] = useState("45");
  const [startPage, setStartPage] = useState("1");

  const days = choice === "custom" ? Number(custom) : choice;
  const first = Number(startPage);
  const valid =
    Number.isInteger(days) &&
    days >= 1 &&
    days <= MAX_TARGET_DAYS &&
    Number.isInteger(first) &&
    first >= 1 &&
    first <= TOTAL_PAGES;
  const perDay = (count: number) => Math.ceil((TOTAL_PAGES - (valid ? first : 1) + 1) / count);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    setPlan(createPlan({ targetDays: days, startPage: first, today, now: Date.now(), previous }));
  };

  const optionClass =
    "motion-fade flex min-h-14 cursor-pointer items-center gap-3 rounded-sm border border-border bg-base px-3 text-sm has-checked:border-primary has-checked:bg-primary-soft";

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <fieldset>
        <legend className="label-caps mb-2">Target khatam</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {PLAN_PRESETS.map((preset) => (
            <label key={preset.days} className={optionClass}>
              <input
                type="radio"
                name="target"
                checked={choice === preset.days}
                onChange={() => setChoice(preset.days)}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              <span>
                <span className="block font-bold text-text">
                  {preset.label}
                  {preset.note ? ` · ${preset.note}` : ""}
                </span>
                <span className="block text-xs text-muted tabular-nums">
                  ±{perDay(preset.days)} halaman per hari
                </span>
              </span>
            </label>
          ))}
          <label className={optionClass}>
            <input
              type="radio"
              name="target"
              checked={choice === "custom"}
              onChange={() => setChoice("custom")}
              className="h-4 w-4 accent-[var(--primary)]"
            />
            <span className="font-bold text-text">Kustom</span>
          </label>
        </div>
      </fieldset>

      {choice === "custom" ? (
        <Field label="Jumlah hari" hint={`1 sampai ${MAX_TARGET_DAYS} hari.`}>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_TARGET_DAYS}
            required
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
            className={`${inputClass} min-h-11`}
          />
        </Field>
      ) : null}

      <Field
        label="Mulai dari halaman"
        hint="Mushaf 604 halaman. Biarkan 1 untuk mulai dari Al-Fatihah."
      >
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={TOTAL_PAGES}
          required
          value={startPage}
          onChange={(event) => setStartPage(event.target.value)}
          className={`${inputClass} min-h-11`}
        />
      </Field>

      <button type="submit" className={primaryButton}>
        Mulai rencana
      </button>
    </form>
  );
}

function statusText({ complete, paused, status, statusPages }: PlanSummary): string {
  if (complete) return "Khatam, alhamdulillah";
  if (paused) return "Dijeda";
  if (status === "ahead") return `Lebih cepat ${statusPages} hal`;
  if (status === "behind") return `Tertinggal ${statusPages} hal`;
  return "Sesuai target";
}

function ActivePlan({ plan, today }: { plan: KhatamPlan; today: string }) {
  const setPlan = useQuranStore((state) => state.setKhatamPlan);
  const summary = summarizePlan(plan, today);
  const { complete, paused, todayTargetPage, isTodayComplete } = summary;
  const nextPage = Math.min(plan.currentPage + 1, TOTAL_PAGES);
  const next = pageStart(nextPage);
  const juz = juzOfPage(nextPage);
  const milestone = pageStart(todayTargetPage);
  const record = (page: number) => setPlan(recordUpTo(plan, page, today));

  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Progres" className="rounded-sm border border-border bg-base p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-base font-bold text-text">{plan.title}</h2>
          <p
            aria-live="polite"
            className={`rounded-sm border px-2 py-0.5 text-sm font-bold ${
              !complete && !paused && summary.status === "behind"
                ? "border-gold text-gold-text"
                : "border-primary text-primary"
            }`}
          >
            {statusText(summary)}
          </p>
        </div>
        <div
          role="progressbar"
          aria-label="Progres khatam"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={summary.percentComplete}
          className="mt-3 h-3 overflow-hidden rounded-sm border border-border bg-surface"
        >
          <div
            className="progress-fill h-full bg-primary"
            style={{ transform: `scaleX(${summary.pagesRead / summary.totalPages})` }}
          />
        </div>
        <p className="mt-2 text-sm text-text tabular-nums">
          {summary.pagesRead} dari {summary.totalPages} halaman · {summary.percentComplete}%
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          <Stat label="Hari ke">
            {summary.day} dari {plan.targetDays}
          </Stat>
          <Stat label="Beruntun">{summary.currentStreakDays} hari</Stat>
          <Stat label="Perkiraan selesai">{formatDay(summary.estimatedFinishDate)}</Stat>
          <Stat label="Target awal">{summary.baselinePagesPerDay} hal per hari</Stat>
        </dl>
      </section>

      {complete ? null : (
        <Section title="Hari ini">
          {paused ? (
            <>
              <p className="text-sm leading-6 text-text">
                Rencana dijeda. Hari selama jeda tidak dihitung.
              </p>
              <button
                type="button"
                onClick={() => setPlan(resumePlan(plan, today, Date.now()))}
                className={`${primaryButton} mt-3 w-full`}
              >
                Lanjutkan rencana
              </button>
            </>
          ) : (
            <>
              <ul className="flex flex-col gap-2 text-sm text-text">
                <Check done={isTodayComplete}>
                  Baca {summary.pagesPerDay} halaman ({summary.todayPagesRead} sudah dibaca)
                </Check>
                <Check done={isTodayComplete}>
                  Sampai halaman {todayTargetPage} · Juz {juzOfPage(todayTargetPage)},{" "}
                  {SURAH_INDEX[milestone.surah - 1].englishName}
                </Check>
              </ul>
              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={isTodayComplete}
                  onClick={() => record(todayTargetPage)}
                  className={primaryButton}
                >
                  {isTodayComplete ? "Target hari ini selesai" : "Catat bacaan hari ini"}
                </button>
                <Link
                  href={surahHref(next.surah, next.ayah)}
                  className={`${secondaryButton} flex flex-col items-center justify-center py-2`}
                >
                  <span>Lanjut baca</span>
                  <span className="text-xs font-normal text-muted">
                    Halaman {nextPage} · {SURAH_INDEX[next.surah - 1].englishName} ayat {next.ayah}
                  </span>
                </Link>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => record(plan.currentPage + 1)}
                    className={secondaryButton}
                  >
                    +1 halaman
                  </button>
                  <button
                    type="button"
                    onClick={() => record(juzEndPage(juz))}
                    className={secondaryButton}
                  >
                    Selesai juz {juz}
                  </button>
                </div>
              </div>
            </>
          )}
        </Section>
      )}

      {paused ? null : <PageForm plan={plan} today={today} />}
      <PlanSettings plan={plan} today={today} summary={summary} />
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-semibold text-text tabular-nums">{children}</dd>
    </div>
  );
}

function Check({ done, children }: { done: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <span
        role="img"
        aria-label={done ? "Selesai" : "Belum selesai"}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border border-primary font-bold text-primary"
      >
        {done ? "✓" : ""}
      </span>
      <span className="tabular-nums">{children}</span>
    </li>
  );
}

function PageForm({ plan, today }: { plan: KhatamPlan; today: string }) {
  const setPlan = useQuranStore((state) => state.setKhatamPlan);
  const [page, setPage] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (page === "") return;
    setPlan(setCurrentPage(plan, Number(page), today));
    setPage("");
  };
  return (
    <Section
      title="Tandai sampai halaman"
      description="Halaman terakhir yang sudah kamu baca. Angka yang lebih kecil mengoreksi catatan."
    >
      <form onSubmit={submit} className="flex gap-2">
        <input
          type="number"
          inputMode="numeric"
          aria-label="Halaman terakhir dibaca"
          min={plan.startPage - 1}
          max={TOTAL_PAGES}
          required
          placeholder={String(plan.currentPage)}
          value={page}
          onChange={(event) => setPage(event.target.value)}
          className={`${inputClass} min-h-11 min-w-0 flex-1`}
        />
        <button type="submit" className={secondaryButton}>
          Tandai
        </button>
      </form>
    </Section>
  );
}

function PlanSettings({
  plan,
  today,
  summary,
}: {
  plan: KhatamPlan;
  today: string;
  summary: PlanSummary;
}) {
  const setPlan = useQuranStore((state) => state.setKhatamPlan);
  const autoAdvance = useQuranStore((state) => state.khatamAutoAdvance);
  const setAutoAdvance = useQuranStore((state) => state.setKhatamAutoAdvance);
  const [days, setDays] = useState(String(plan.targetDays));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setPlan(updatePlan(plan, { targetDays: Number(days) }, Date.now()));
  };

  return (
    <Section title="Atur rencana">
      <label className="flex min-h-12 cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          checked={autoAdvance}
          onChange={(event) => setAutoAdvance(event.target.checked)}
          className="h-4 w-4 accent-[var(--primary)]"
        />
        <span>
          <span className="block text-sm font-semibold text-text">Catat otomatis saat membaca</span>
          <span className="block text-xs text-muted">
            Halaman dihitung saat kamu membaca berurutan ke halaman berikutnya.
          </span>
        </span>
      </label>

      <form onSubmit={submit} className="mt-3 flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Field label="Ubah target (hari)">
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_TARGET_DAYS}
              required
              value={days}
              onChange={(event) => setDays(event.target.value)}
              className={`${inputClass} min-h-11`}
            />
          </Field>
        </div>
        <button type="submit" className={secondaryButton}>
          Simpan
        </button>
      </form>

      <div className="mt-3 flex flex-col gap-2">
        {summary.complete || summary.paused ? null : (
          <button
            type="button"
            onClick={() => setPlan(pausePlan(plan, today, Date.now()))}
            className={secondaryButton}
          >
            Jeda rencana
          </button>
        )}
        <ConfirmButton
          label="Ulangi dari awal"
          question="Ulangi rencana ini mulai hari ini? Progres dan catatan hariannya dikosongkan."
          confirmLabel="Ulangi"
          onConfirm={() => setPlan(resetPlan(plan, today, Date.now()))}
        />
        <ConfirmButton
          label="Hapus rencana"
          question="Hapus rencana khatam ini?"
          confirmLabel="Hapus"
          onConfirm={() => setPlan(removePlan(plan, Date.now()))}
        />
      </div>
    </Section>
  );
}
