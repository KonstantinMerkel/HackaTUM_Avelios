import type {
  DashboardRadarPoint,
  DashboardTimeEffectiveness,
  MetricKey,
} from "@app/shared";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  type BaseTickContentProps,
} from "recharts";
import { cn } from "cn";
import { useEffect, useState } from "react";
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from "@/components/ui/chart";
import { METRIC_LABELS } from "./metrics";

const scoreConfig = {
  score: { label: "Average score", color: "var(--chart-2)" },
} satisfies ChartConfig;

function radarLabel(key: MetricKey): string {
  return key === "timeEffectiveness"
    ? `${METRIC_LABELS[key]} (all sessions)`
    : METRIC_LABELS[key];
}

/** Greedy wrap so long axis labels, including the all-sessions note, stay inside. */
function wrapLabel(value: string, maxLength = 14): string[] {
  if (value.length <= maxLength) {
    return [value];
  }

  const words = value.split(" ");

  if (words.length === 1) {
    const hyphen = value.indexOf("-");

    if (hyphen > 0 && hyphen < value.length - 1) {
      return [value.slice(0, hyphen + 1), value.slice(hyphen + 1)];
    }

    return [value];
  }

  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;

    if (current && candidate.length > maxLength) {
      lines.push(current);
      current = word;
      continue;
    }

    current = candidate;
  }

  if (current) {
    lines.push(current);
  }

  return lines;
}

function RadarTick({ x, y, textAnchor, payload }: BaseTickContentProps) {
  const lines = wrapLabel(String(payload.value));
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
      {lines.map((line, index) => (
        <tspan
          key={`${line}-${index}`}
          x={xPosition}
          dy={index === 0 ? (lines.length > 1 ? "-0.1em" : "0.35em") : "1.1em"}
        >
          {line}
        </tspan>
      ))}
    </text>
  );
}

interface RadarDatum {
  key: MetricKey;
  metric: string;
  score: number;
}

/** Desktop panels are wide and short, so the radar fills their height; phones keep the square. */
function useWidePanel(): boolean {
  const query = "(min-width: 1024px)";
  const [wide, setWide] = useState(() =>
    typeof window === "undefined" ? false : window.matchMedia(query).matches,
  );

  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setWide(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, []);

  return wide;
}

interface RadarTooltipProps {
  active?: boolean;
  payload?: { payload?: RadarDatum }[];
  timeEffectiveness: DashboardTimeEffectiveness;
}

const VERDICT_ROWS = [
  { key: "within_expected", label: "Finished in good time" },
  { key: "over_expected", label: "Took longer than expected" },
  { key: "time_limit", label: "Reached the time limit" },
] as const;

function RadarTooltip({ active, payload, timeEffectiveness }: RadarTooltipProps) {
  const datum = payload?.[0]?.payload;

  if (!active || !datum) {
    return null;
  }

  return (
    <div
      data-testid="radar-tooltip"
      className="grid min-w-44 gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl"
    >
      <p className="font-medium">{datum.metric}</p>
      <p className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground">Average score</span>
        <span className="font-mono font-medium tabular-nums">{Math.round(datum.score)}</span>
      </p>
      {datum.key === "timeEffectiveness" ? (
        <div data-testid="radar-time-details" className="grid gap-1 border-t pt-1.5">
          <p className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Finished within expected time</span>
            <span className="font-mono font-medium tabular-nums">
              {timeEffectiveness.withinExpectedPercent === null
                ? "n/a"
                : `${Math.round(timeEffectiveness.withinExpectedPercent)}%`}
            </span>
          </p>
          {VERDICT_ROWS.map(({ key, label }) => (
            <p key={key} className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">{label}</span>
              <span className="font-mono font-medium tabular-nums">
                {timeEffectiveness.verdictCounts[key]}
              </span>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function SkillRadarChart({
  points,
  timeEffectiveness,
}: {
  points: DashboardRadarPoint[];
  timeEffectiveness: DashboardTimeEffectiveness;
}) {
  const wide = useWidePanel();
  const data: RadarDatum[] = points.flatMap((point) =>
    point.average === null
      ? []
      : [
          {
            key: point.key,
            metric: radarLabel(point.key),
            score: point.average,
          },
        ],
  );

  return (
    <div data-testid="radar-chart" className="h-full min-h-0">
      {data.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          Skills appear after your first evaluated session.
        </p>
      ) : (
        <ChartContainer
          config={scoreConfig}
          className={cn(
            "w-full",
            wide ? "aspect-auto h-full min-h-0" : "mx-auto aspect-square max-h-[340px]",
          )}
        >
          <RadarChart
            data={data}
            outerRadius={wide ? "70%" : "50%"}
            margin={wide ? { top: 0, right: 0, bottom: 0, left: 0 } : undefined}
          >
            <ChartTooltip
              cursor={false}
              content={<RadarTooltip timeEffectiveness={timeEffectiveness} />}
            />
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
    </div>
  );
}
