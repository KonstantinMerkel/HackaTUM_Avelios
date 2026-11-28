import type { Dashboard, DashboardSessionSummary } from "@app/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon, LoaderCircleIcon } from "lucide-react";
import { cn } from "cn";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CaseMapView } from "@/components/dashboard/case-map";
import { MissedCategories } from "@/components/dashboard/missed-categories";
import { formatSessionDate } from "@/components/dashboard/metrics";
import { SkillRadarChart } from "@/components/dashboard/radar-chart";
import { SessionList } from "@/components/dashboard/session-list";
import { SkillTrendChart } from "@/components/dashboard/trend-chart";
import { WeakestMetricCard } from "@/components/dashboard/weakest-metric";
import { useStartCase } from "@/components/session/use-start-case";
import { api } from "@/lib/api";

export const Route = createFileRoute("/dashboard")({
  component: DashboardPage,
});

async function fetchDashboard(): Promise<Dashboard> {
  const response = await api.api.dashboard.$get();

  if (!response.ok) {
    throw new Error(`The dashboard could not be loaded (${response.status})`);
  }

  return response.json();
}

function averageScore(sessions: DashboardSessionSummary[]): number | null {
  const scores = sessions.flatMap((session) =>
    session.overallScore === null ? [] : [session.overallScore],
  );

  return scores.length === 0
    ? null
    : scores.reduce((sum, score) => sum + score, 0) / scores.length;
}

function DashboardPage() {
  const dashboardQuery = useQuery({
    queryKey: ["dashboard"],
    queryFn: fetchDashboard,
  });

  if (dashboardQuery.isPending) {
    return <DashboardLoading />;
  }

  if (dashboardQuery.isError) {
    return (
      <div data-testid="dashboard-page" className="flex flex-col gap-4">
        <DashboardHeader />
        <Alert variant="destructive">
          <AlertTitle>Dashboard unavailable</AlertTitle>
          <AlertDescription>{dashboardQuery.error.message}</AlertDescription>
        </Alert>
        <Button className="self-start" variant="outline" onClick={() => dashboardQuery.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const dashboard = dashboardQuery.data;

  if (dashboard.sessions.length === 0) {
    return (
      <div data-testid="dashboard-page" className="flex flex-col gap-4">
        <DashboardHeader />
        <section
          data-testid="dashboard-empty"
          className="dashboard-panel flex flex-col items-start gap-3 rounded-xl bg-card p-6 ring-1 ring-foreground/10"
        >
          <h2 className="font-medium">No sessions yet</h2>
          <p className="text-sm text-muted-foreground">
            Your score, skills, focus area and trends appear after your first conversation.
          </p>
          <StartCaseButton label="Start your first case" />
        </section>
      </div>
    );
  }

  return <DashboardView dashboard={dashboard} />;
}

type InsightTab = "skills" | "trends" | "gaps";

const INSIGHT_TABS: { key: InsightTab; label: string }[] = [
  { key: "skills", label: "Skills" },
  { key: "trends", label: "Trends" },
  { key: "gaps", label: "Checklist gaps" },
];

/**
 * The dashboard on one screen. On large screens the page is exactly one
 * viewport high: the title and score tiles on top, the case map as the
 * centrepiece on the left, and on the right the insights (skills, trends and
 * checklist gaps as tabs), the focus area and the session list, which scrolls
 * inside its panel. Smaller screens stack the same parts and scroll the page.
 */
function DashboardView({ dashboard }: { dashboard: Dashboard }) {
  const [tab, setTab] = useState<InsightTab>("skills");

  // Sessions arrive newest first.
  const window = dashboard.sessions.slice(0, dashboard.windowSize);
  const previous = dashboard.sessions.slice(dashboard.windowSize, dashboard.windowSize * 2);
  const recentAverage = averageScore(window);
  const previousAverage = averageScore(previous);
  const delta =
    recentAverage !== null && previousAverage !== null
      ? Math.round(recentAverage) - Math.round(previousAverage)
      : null;

  const coverages = dashboard.trend.flatMap((point) =>
    point.fulfillmentPercent === null ? [] : [point.fulfillmentPercent],
  );
  const coverage =
    coverages.length === 0
      ? null
      : Math.round(coverages.reduce((sum, value) => sum + value, 0) / coverages.length);

  const latest = dashboard.sessions[0];
  const topMissed = dashboard.mostMissedCategories[0];

  return (
    <div data-testid="dashboard-page" className="dashboard-fit flex flex-col gap-4">
      <div className="flex shrink-0 flex-col gap-3 lg:flex-row lg:items-stretch lg:gap-4">
        <DashboardHeader className="lg:w-72 lg:shrink-0 lg:self-center" />

        {/* Side by side even on phones, so the case map stays near the top. */}
        <div className="grid min-w-0 flex-1 grid-cols-3 gap-2 sm:gap-3">
          <SummaryStat
            testId="dashboard-average-score"
            label={`Average score, last ${Math.min(window.length, dashboard.windowSize)}`}
            value={recentAverage === null ? "n/a" : `${Math.round(recentAverage)}/100`}
            hint={
              delta === null
                ? "Nothing earlier to compare with yet"
                : `${delta > 0 ? "+" : ""}${delta} vs the ${previous.length} before`
            }
          />
          <SummaryStat
            testId="dashboard-session-count"
            label="Sessions"
            value={String(dashboard.sessionCount)}
            hint={latest ? `Last on ${formatSessionDate(latest.startedAt)}` : undefined}
          />
          <SummaryStat
            testId="dashboard-coverage"
            label="Checklist coverage, recent"
            value={coverage === null ? "n/a" : `${coverage}%`}
            hint={
              topMissed
                ? `Least asked: ${topMissed.category} (${Math.round(topMissed.coverageRate)}%)`
                : "No category stands out as missed"
            }
          />
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
        <section
          data-testid="dashboard-case-map"
          aria-labelledby="case-map-title"
          className="dashboard-panel flex min-h-0 min-w-0 flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5 lg:col-span-7"
        >
          <div className="flex shrink-0 flex-col items-start gap-3 sm:flex-row sm:justify-between">
            <div className="min-w-0 space-y-1">
              <h2 id="case-map-title" className="font-heading text-lg font-medium tracking-tight">
                Your case map
              </h2>
              <p className="text-sm text-muted-foreground">
                Every case in the library, placed by clinical similarity and marked by how your
                decision went. Your next case comes from the dashed focus areas, where your weak
                spots are, and away from what you played recently.
              </p>
            </div>
            <StartCaseButton label="Start next case" />
          </div>
          <div className="min-h-0 flex-1">
            <CaseMapView fill />
          </div>
        </section>

        <div className="flex min-h-0 min-w-0 flex-col gap-4 lg:col-span-5">
          <section
            data-testid="dashboard-insights"
            aria-label="Skills, trends and checklist gaps"
            className="dashboard-panel flex shrink-0 flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
          >
            <div role="tablist" aria-label="Insights" className="dashboard-tabs flex gap-1">
              {INSIGHT_TABS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  id={`dashboard-tab-${item.key}`}
                  data-testid={`dashboard-tab-${item.key}`}
                  aria-selected={tab === item.key}
                  aria-controls={`dashboard-panel-${item.key}`}
                  onClick={() => setTab(item.key)}
                  className="rounded-md px-3 py-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-selected:bg-card aria-selected:text-foreground aria-selected:shadow-sm"
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Panels stay mounted so hidden charts keep their state. */}
            <div
              role="tabpanel"
              id="dashboard-panel-skills"
              aria-labelledby="dashboard-tab-skills"
              hidden={tab !== "skills"}
              className="dashboard-insight"
            >
              <SkillRadarChart points={dashboard.radar} timeEffectiveness={dashboard.timeEffectiveness} />
            </div>
            <div
              role="tabpanel"
              id="dashboard-panel-trends"
              aria-labelledby="dashboard-tab-trends"
              hidden={tab !== "trends"}
              className="dashboard-insight"
            >
              <SkillTrendChart trend={dashboard.trend} defaultMetric={dashboard.weakestMetric?.key} />
            </div>
            <div
              role="tabpanel"
              id="dashboard-panel-gaps"
              aria-labelledby="dashboard-tab-gaps"
              hidden={tab !== "gaps"}
              className="dashboard-insight overflow-y-auto"
            >
              <MissedCategories categories={dashboard.mostMissedCategories} />
            </div>
          </section>

          <WeakestMetricCard metric={dashboard.weakestMetric} sessions={dashboard.sessions} />

          <section
            aria-labelledby="sessions-title"
            className="dashboard-panel flex min-h-0 min-w-0 flex-1 flex-col gap-1 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
          >
            <div className="flex shrink-0 items-baseline justify-between gap-2">
              <h2 id="sessions-title" className="font-medium">
                Sessions
              </h2>
              <span className="text-xs text-muted-foreground">Select one to open its feedback</span>
            </div>
            {/* Scrolls inside the panel, so the page itself does not. */}
            <div className="max-h-96 min-h-0 flex-1 overflow-y-auto pr-1 lg:max-h-none">
              <SessionList sessions={dashboard.sessions} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function StartCaseButton({ label }: { label: string }) {
  const startCase = useStartCase();

  return (
    <div className="flex shrink-0 flex-col items-start gap-1">
      <Button
        data-testid="dashboard-next-case"
        onClick={() => startCase.mutate({})}
        disabled={startCase.isPending}
      >
        {startCase.isPending ? (
          <LoaderCircleIcon data-icon="inline-start" className="animate-spin" />
        ) : null}
        {startCase.isPending ? "Selecting a case..." : label}
        {startCase.isPending ? null : <ArrowRightIcon data-icon="inline-end" />}
      </Button>
      {startCase.isError ? (
        <p className="text-sm text-muted-foreground">
          {startCase.error.message}{" "}
          <Link to="/" className="underline underline-offset-4 hover:text-foreground">
            Open the training view
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function DashboardHeader({ className }: { className?: string }) {
  return (
    <header className={cn("space-y-1", className)}>
      <h1 className="font-heading text-2xl font-medium tracking-tight">Progress dashboard</h1>
      <p className="text-sm text-muted-foreground">
        Where you stand across your training conversations, and what to work on next.
      </p>
    </header>
  );
}

interface SummaryStatProps {
  testId: string;
  label: string;
  value: string;
  hint?: string;
}

function SummaryStat({ testId, label, value, hint }: SummaryStatProps) {
  return (
    <div
      data-testid={testId}
      className="summary-stat min-w-0 rounded-xl bg-card px-3 py-3 ring-1 ring-foreground/10 sm:px-4"
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-heading text-xl font-semibold tracking-tight sm:text-2xl">{value}</p>
      {hint ? (
        <p className="mt-1 hidden truncate text-xs text-muted-foreground sm:block" title={hint}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function DashboardLoading() {
  return (
    <div data-testid="dashboard-page" className="flex flex-col gap-4" aria-busy="true">
      <DashboardHeader />
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-[92px] rounded-xl" />
        <Skeleton className="h-[92px] rounded-xl" />
        <Skeleton className="h-[92px] rounded-xl" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-[380px] rounded-xl" />
        <Skeleton className="h-[380px] rounded-xl" />
      </div>
      <Skeleton className="h-11 rounded-xl" />
      <Skeleton className="h-11 rounded-xl" />
      <Skeleton className="h-11 rounded-xl" />
    </div>
  );
}
