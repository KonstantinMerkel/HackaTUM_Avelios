import type { Feedback } from "@app/shared";
import { cn } from "cn";
import { useMemo } from "react";
import {
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Badge } from "@/components/ui/badge";
import { formatClock } from "@/components/session/time";

const chartConfig = {
  percent: {
    label: "Checklist covered",
    color: "var(--chart-2)",
  },
} satisfies ChartConfig;

interface FulfillmentDatum {
  tMs: number;
  percent: number;
  finding: string;
}

function shortFinding(finding: string): string {
  return finding.length > 18 ? `${finding.slice(0, 17)}...` : finding;
}

export interface FulfillmentChartProps {
  feedback: Feedback;
  /** Leaves out the heading, for use inside a titled section. */
  bare?: boolean;
  className?: string;
}

export function FulfillmentChart({ feedback, bare = false, className }: FulfillmentChartProps) {
  const { fulfillment, checklist, durationMs } = feedback;

  const data = useMemo<FulfillmentDatum[]>(() => {
    const points: FulfillmentDatum[] = fulfillment.map((point) => ({
      tMs: point.tMs,
      percent: point.percent,
      finding: point.finding,
    }));

    if (points.length === 0 || points[0]?.tMs !== 0) {
      points.unshift({ tMs: 0, percent: 0, finding: "Start" });
    }

    return points;
  }, [fulfillment]);

  const missed = checklist.filter((item) => !item.covered);
  const maxTime = Math.max(durationMs, data[data.length - 1]?.tMs ?? 0, 60_000);

  // Findings found in quick succession would stack their labels on top of each
  // other, so only label points that are far enough apart on the time axis.
  const labelled = useMemo(() => {
    let lastLabelTime = -Infinity;

    return data.map((point, index) => {
      const isLast = index === data.length - 1;
      const isFarEnough = point.tMs - lastLabelTime >= maxTime * 0.15;
      const show = isLast || isFarEnough;

      if (show) {
        lastLabelTime = point.tMs;
      }

      return { ...point, label: show ? point.finding : "" };
    });
  }, [data, maxTime]);

  return (
    <section
      data-testid="fulfillment-chart"
      aria-labelledby="fulfillment-title"
      className={cn("flex flex-col gap-3", className)}
    >
      <div className={bare ? "sr-only" : undefined}>
        <h2 id="fulfillment-title" className="font-heading text-lg font-medium">
          Checklist fulfillment
        </h2>
        <p className="text-sm text-muted-foreground">
          Cumulative share of checklist findings uncovered over the conversation.
        </p>
      </div>

      <div className="rounded-xl bg-card p-3 ring-1 ring-foreground/10">
        <ChartContainer config={chartConfig} className="aspect-auto h-64 w-full">
          <LineChart data={labelled} margin={{ top: 24, right: 16, bottom: 4, left: 0 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="tMs"
              type="number"
              domain={[0, maxTime]}
              tickCount={5}
              tickFormatter={(value) => formatClock(Number(value))}
              tickLine={false}
              axisLine={false}
              minTickGap={24}
            />
            <YAxis
              domain={[0, 100]}
              tickFormatter={(value) => `${Math.round(Number(value))}%`}
              tickLine={false}
              axisLine={false}
              width={44}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  hideIndicator
                  labelFormatter={(_, payload) => {
                    const datum = payload?.[0]?.payload as FulfillmentDatum | undefined;
                    return datum ? `${formatClock(datum.tMs)} / ${datum.finding}` : "";
                  }}
                  formatter={(value) => [`${Math.round(Number(value))}%`, "Checklist"]}
                />
              }
            />
            <Line
              type="stepAfter"
              dataKey="percent"
              name="Checklist"
              stroke="var(--color-percent)"
              strokeWidth={2}
              dot={{ r: 3, fill: "var(--color-percent)", strokeWidth: 0 }}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="label"
                position="top"
                offset={8}
                className="fill-muted-foreground"
                fontSize={10}
                formatter={(value) => (value ? shortFinding(String(value)) : "")}
              />
            </Line>
          </LineChart>
        </ChartContainer>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Findings over time</h3>
          {fulfillment.length === 0 ? (
            <p className="text-sm text-muted-foreground">No checklist findings were uncovered.</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {fulfillment.map((point) => (
                <li
                  key={`${point.checklistItemId}-${point.tMs}`}
                  className="flex items-baseline gap-3 text-sm"
                >
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {formatClock(point.tMs)}
                  </span>
                  <span className="flex-1">{point.finding}</span>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {Math.round(point.percent)}%
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div data-testid="missed-items" className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Missed items</h3>
          {missed.length === 0 ? (
            <p className="text-sm text-muted-foreground">All checklist items were covered.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {missed.map((item) => (
                <li key={item.itemId} className="flex items-start gap-2 text-sm">
                  <Badge variant="outline" className="mt-0.5 shrink-0">
                    {item.category}
                  </Badge>
                  <span className="text-muted-foreground">{item.finding}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
