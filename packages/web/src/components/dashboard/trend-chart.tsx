import {
  METRIC_KEYS,
  type DashboardSessionPoint,
  type MetricKey,
} from "@app/shared";
import { useState } from "react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  METRIC_LABELS,
  formatTrendSessionDate,
} from "./metrics";

type TrendKey = MetricKey | "fulfillment";

const options: { key: TrendKey; label: string }[] = [
  ...METRIC_KEYS.map((key) => ({ key, label: METRIC_LABELS[key] })),
  { key: "fulfillment", label: "Fulfillment" },
];

export function SkillTrendChart({
  trend,
  defaultMetric,
}: {
  trend: DashboardSessionPoint[];
  defaultMetric?: MetricKey;
}) {
  const [selected, setSelected] = useState<TrendKey>(defaultMetric ?? "empathy");

  if (trend.length === 0) {
    return (
      <div data-testid="trend-chart">
        <p className="py-10 text-center text-sm text-muted-foreground">
          Trends appear after your first evaluated session.
        </p>
      </div>
    );
  }

  const data = trend.map((point) => ({
    label: formatTrendSessionDate(point.startedAt),
    score:
      selected === "fulfillment"
        ? point.fulfillmentPercent
        : point.scores[selected],
  }));

  const selectedLabel =
    selected === "fulfillment" ? "Fulfillment" : METRIC_LABELS[selected];
  const hasValues = data.some((point) => point.score !== null);

  const config = {
    score: { label: selectedLabel, color: "var(--chart-2)" },
  } satisfies ChartConfig;

  return (
    <div data-testid="trend-chart" className="space-y-4">
      <div className="flex flex-wrap gap-1" role="group" aria-label="Trend metric">
        {options.map((option) => (
          <Button
            key={option.key}
            type="button"
            size="xs"
            variant={selected === option.key ? "secondary" : "ghost"}
            aria-pressed={selected === option.key}
            onClick={() => setSelected(option.key)}
          >
            {option.label}
          </Button>
        ))}
      </div>
      <ChartContainer config={config} className="aspect-auto h-[260px] w-full">
        <LineChart data={data} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis domain={[0, 100]} tickLine={false} axisLine={false} width={32} />
          <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
          <Line
            dataKey="score"
            type="monotone"
            stroke="var(--color-score)"
            strokeWidth={2}
            dot={{ r: 3 }}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartContainer>
      {hasValues ? null : (
        <p className="text-center text-xs text-muted-foreground">
          {selectedLabel} has no scores in this window.
        </p>
      )}
    </div>
  );
}
