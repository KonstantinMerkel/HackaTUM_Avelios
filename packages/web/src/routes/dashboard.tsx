import type { Dashboard } from "@app/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CaseMapView } from "@/components/dashboard/case-map";
import { MissedCategories } from "@/components/dashboard/missed-categories";
import { SkillRadarChart } from "@/components/dashboard/radar-chart";
import { SessionList } from "@/components/dashboard/session-list";
import { SkillTrendChart } from "@/components/dashboard/trend-chart";
import { WeakestMetricCard } from "@/components/dashboard/weakest-metric";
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

function DashboardPage() {
  const navigate = useNavigate();
  const dashboardQuery = useQuery({
    queryKey: ["dashboard"],
    queryFn: fetchDashboard,
  });

  const startSession = useMutation({
    mutationFn: async () => {
      const response = await api.api.sessions.$post({ json: { mode: "text" } });

      if (!response.ok) {
        throw new Error(`A new case could not be started (${response.status})`);
      }

      return response.json();
    },
    onSuccess: (session) => {
      navigate({ to: "/session/$sessionId", params: { sessionId: session.id } });
    },
  });

  if (dashboardQuery.isPending) {
    return <DashboardLoading />;
  }

  if (dashboardQuery.isError) {
    return (
      <div data-testid="dashboard-page" className="space-y-6">
        <DashboardHeader />
        <Alert variant="destructive">
          <AlertTitle>Dashboard unavailable</AlertTitle>
          <AlertDescription>{dashboardQuery.error.message}</AlertDescription>
        </Alert>
        <Button variant="outline" onClick={() => dashboardQuery.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const dashboard = dashboardQuery.data;

  if (dashboard.sessions.length === 0) {
    return (
      <div data-testid="dashboard-page" className="space-y-6">
        <DashboardHeader />
        <Card data-testid="dashboard-empty">
          <CardHeader>
            <CardTitle>No sessions yet</CardTitle>
            <CardDescription>
              Your skill radar, trends and missed checklist categories appear after your first
              conversation.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button
              onClick={() => startSession.mutate()}
              disabled={startSession.isPending}
            >
              {startSession.isPending ? "Starting a case..." : "Start your first case"}
            </Button>
            {startSession.isError ? (
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>{startSession.error.message}</p>
                <Link
                  to="/"
                  className="underline underline-offset-4 hover:text-foreground"
                >
                  Open the training view
                </Link>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    );
  }

  // Average session score (skills, checklist and diagnosis) over the window.
  const sessionScores = dashboard.sessions
    .slice(0, dashboard.windowSize)
    .flatMap((session) => (session.overallScore === null ? [] : [session.overallScore]));
  const overallAverage =
    sessionScores.length === 0
      ? null
      : Math.round(sessionScores.reduce((sum, score) => sum + score, 0) / sessionScores.length);

  return (
    <div data-testid="dashboard-page" className="space-y-6">
      <header className="space-y-3">
        <div className="space-y-1">
          <h1 className="font-heading text-2xl font-medium tracking-tight">Progress dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Skill trends across your training conversations. Select any session to reopen its
            feedback.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary">
            {dashboard.sessionCount} {dashboard.sessionCount === 1 ? "session" : "sessions"}
          </Badge>
          <Badge variant="outline">
            Overall {overallAverage === null ? "n/a" : `${overallAverage}/100`}
          </Badge>
          <Badge variant="outline">Window: last {dashboard.windowSize}</Badge>
        </div>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Skills</CardTitle>
            <CardDescription>
              Recent-window averages, with time effectiveness across all sessions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SkillRadarChart
              points={dashboard.radar}
              timeEffectiveness={dashboard.timeEffectiveness}
            />
          </CardContent>
        </Card>
        <WeakestMetricCard
          metric={dashboard.weakestMetric}
          sessions={dashboard.sessions}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Trends</CardTitle>
          <CardDescription>
            Score per evaluated session, including checklist fulfillment.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SkillTrendChart
            trend={dashboard.trend}
            defaultMetric={dashboard.weakestMetric?.key}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Case map</CardTitle>
          <CardDescription>
            Every case placed by clinical similarity. Your next case is drawn from the dashed focus
            areas, away from what you played recently.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CaseMapView />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Most missed checklist categories</CardTitle>
            <CardDescription>
              Categories asked about least often across evaluated sessions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <MissedCategories categories={dashboard.mostMissedCategories} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Session history</CardTitle>
            <CardDescription>Select a session to open its feedback.</CardDescription>
          </CardHeader>
          <CardContent>
            <SessionList sessions={dashboard.sessions} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function DashboardHeader() {
  return (
    <header className="space-y-1">
      <h1 className="font-heading text-2xl font-medium tracking-tight">Progress dashboard</h1>
      <p className="text-sm text-muted-foreground">
        Skill trends across your training conversations.
      </p>
    </header>
  );
}

function DashboardLoading() {
  return (
    <div data-testid="dashboard-page" className="space-y-6" aria-busy="true">
      <DashboardHeader />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-[340px] rounded-xl" />
        <Skeleton className="h-[340px] rounded-xl" />
      </div>
      <Skeleton className="h-[340px] rounded-xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-[240px] rounded-xl" />
        <Skeleton className="h-[240px] rounded-xl" />
      </div>
    </div>
  );
}
