import type { DashboardRadarPoint } from "@app/shared";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  type BaseTickContentProps,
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

/** Wraps long axis labels so they stay inside the chart on narrow cards. */
function wrapLabel(value: string): string[] {
  if (value.length <= 12) {
    return [value];
  }

  const hyphen = value.indexOf("-");

  if (hyphen > 0 && hyphen < value.length - 1) {
    return [value.slice(0, hyphen + 1), value.slice(hyphen + 1)];
  }

  const space = value.indexOf(" ");

  if (space > 0) {
    return [value.slice(0, space), value.slice(space + 1)];
  }

  return [value];
}

function RadarTick({ x, y, textAnchor, payload }: BaseTickContentProps) {
  const [first, second] = wrapLabel(String(payload.value));
  const xPosition = Number(x);
  const yPosition = Number(y);

  return (
    <text
      x={xPosition}
      y={yPosition}
      textAnchor={textAnchor}
      fontSize={11}
      className="fill-muted-foreground"
    >
      <tspan x={xPosition} dy={second ? "-0.1em" : "0.35em"}>
        {first}
      </tspan>
      {second ? (
        <tspan x={xPosition} dy="1.1em">
          {second}
        </tspan>
      ) : null}
    </text>
  );
}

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
          className="mx-auto aspect-square max-h-[320px] w-full"
        >
          <RadarChart data={data} outerRadius="62%">
            <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
            <PolarGrid />
            <PolarAngleAxis dataKey="metric" tick={(props) => <RadarTick {...props} />} />
            <PolarRadiusAxis angle={90} domain={[0, 100]} tick={false} axisLine={false} />
            <Radar
              dataKey="score"
              fill="var(--color-score)"
              fillOpacity={0.22}
              stroke="var(--color-score)"
              strokeWidth={2}
              isAnimationActive={false}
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
