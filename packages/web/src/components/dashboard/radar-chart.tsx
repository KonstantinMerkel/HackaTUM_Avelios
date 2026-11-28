import type { DashboardRadarPoint } from "@app/shared";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
} from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { METRIC_LABELS } from "./metrics";

const scoreConfig = {
  score: { label: "Average score", color: "var(--chart-2)" },
} satisfies ChartConfig;

export function SkillRadarChart({ points }: { points: DashboardRadarPoint[] }) {
  const data = points.flatMap((point) =>
    point.average === null
      ? []
      : [{ metric: METRIC_LABELS[point.key], score: point.average }],
  );

  const balanceMissing =
    points.some((point) => point.key === "conversationBalance" && point.average === null);

  return (
    <div data-testid="radar-chart" className="space-y-2">
      {data.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          Skills appear after your first evaluated session.
        </p>
      ) : (
        <ChartContainer
          config={scoreConfig}
          className="mx-auto aspect-square max-h-[300px] w-full"
        >
          <RadarChart data={data} outerRadius="72%">
            <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
            <PolarGrid />
            <PolarAngleAxis dataKey="metric" tick={{ fontSize: 11 }} />
            <PolarRadiusAxis angle={90} domain={[0, 100]} tick={false} axisLine={false} />
            <Radar
              dataKey="score"
              fill="var(--color-score)"
              fillOpacity={0.22}
              stroke="var(--color-score)"
              strokeWidth={2}
            />
          </RadarChart>
        </ChartContainer>
      )}
      {balanceMissing ? (
        <p className="text-center text-xs text-muted-foreground">
          Conversation balance only counts voice sessions.
        </p>
      ) : null}
    </div>
  );
}
