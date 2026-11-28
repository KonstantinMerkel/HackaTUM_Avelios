import type { CaseMap, CaseMapFocus, CaseMapGroupLabel, CaseMapPoint } from "@app/shared";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis, usePlotArea } from "recharts";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";

const config = {
  played: { label: "Played", color: "var(--map-played)" },
  unplayed: { label: "Not played yet", color: "var(--map-unplayed)" },
  focus: { label: "Focus area", color: "var(--map-focus)" },
} satisfies ChartConfig;

const PADDING = 0.12;

/** Axis range fitted to the data, so the cloud fills the card. */
function domainOf(values: number[]): [number, number] {
  const low = Math.min(...values);
  const high = Math.max(...values);
  return [Math.round((low - PADDING) * 100) / 100, Math.round((high + PADDING) * 100) / 100];
}

async function fetchCaseMap(): Promise<CaseMap> {
  const response = await api.api.dashboard["case-map"].$get();

  if (!response.ok) {
    throw new Error(`The case map could not be loaded (${response.status})`);
  }

  return response.json();
}

const MAX_LISTED_PATTERNS = 4;

/** Strongest patterns first (the API orders them), the rest summarised. */
function patternList(patterns: string[]): string {
  const shown = patterns.slice(0, MAX_LISTED_PATTERNS).map(patternLabel).join(", ");
  const rest = patterns.length - MAX_LISTED_PATTERNS;
  return rest > 0 ? `${shown} and ${rest} more` : shown;
}

/** "topic:acute chest pain" -> "acute chest pain"; categories are marked. */
export function patternLabel(key: string): string {
  const separator = key.indexOf(":");
  const kind = key.slice(0, separator);
  const name = key.slice(separator + 1);
  return kind === "category" ? `${name} (checklist)` : name;
}

type FocusDatum = CaseMapFocus & { kind: "focus"; spanX: number; spanY: number };
type PointDatum = CaseMapPoint & { kind: "point" };
type LabelDatum = CaseMapGroupLabel & { kind: "label" };
type Datum = FocusDatum | PointDatum | LabelDatum;

interface ShapeProps {
  cx?: number;
  cy?: number;
  payload?: Datum;
}

function PointShape({ cx = 0, cy = 0, payload }: ShapeProps) {
  if (!payload || payload.kind !== "point") {
    return null;
  }

  const played = payload.sessions.length > 0;

  return (
    <g style={{ cursor: played ? "pointer" : "default" }}>
      {/* Larger invisible hit target than the visible mark. */}
      <circle cx={cx} cy={cy} r={11} fill="transparent" />
      <circle
        cx={cx}
        cy={cy}
        r={played ? 6 : 4}
        fill={played ? "var(--map-played)" : "var(--map-unplayed)"}
        stroke="var(--card)"
        strokeWidth={2}
      />
    </g>
  );
}

/** Rendered as an element so it can read the plot area; radius is in map units. */
function FocusShape({ cx = 0, cy = 0, payload }: ShapeProps) {
  const plot = usePlotArea();

  if (!payload || payload.kind !== "focus" || !plot) {
    return null;
  }

  return (
    <ellipse
      cx={cx}
      cy={cy}
      rx={Math.max(18, (payload.radius * plot.width) / payload.spanX)}
      ry={Math.max(18, (payload.radius * plot.height) / payload.spanY)}
      fill="var(--map-focus)"
      fillOpacity={0.16}
      stroke="var(--map-focus)"
      strokeWidth={2}
      strokeDasharray="5 4"
    />
  );
}

function LabelShape({ cx = 0, cy = 0, payload }: ShapeProps) {
  if (!payload || payload.kind !== "label") {
    return null;
  }

  return (
    <text
      x={cx}
      y={cy}
      textAnchor="middle"
      dominantBaseline="middle"
      fontSize={11}
      fontWeight={500}
      className="pointer-events-none fill-muted-foreground"
      style={{ paintOrder: "stroke", stroke: "var(--card)", strokeWidth: 4 }}
    >
      {payload.group}
    </text>
  );
}

function MapTooltip({ active, payload }: { active?: boolean; payload?: { payload?: Datum }[] }) {
  const datum = payload?.[0]?.payload;

  if (!active || !datum || datum.kind === "label") {
    return null;
  }

  return (
    <div className="max-w-64 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      {datum.kind === "focus" ? (
        <>
          <p className="font-medium">Focus area, {Math.round(datum.share * 100)}% of draws</p>
          <p className="text-muted-foreground">{patternList(datum.patterns)}</p>
        </>
      ) : (
        <>
          <p className="font-medium">{datum.group}</p>
          <p className="text-muted-foreground">{datum.topics.join(", ")}</p>
          <p className="mt-1 text-muted-foreground">
            {datum.complexity} complexity,{" "}
            {datum.sessions.length === 0
              ? "not played yet"
              : `played ${datum.sessions.length === 1 ? "once" : `${datum.sessions.length} times`}, click to open`}
          </p>
        </>
      )}
    </div>
  );
}

function LegendSwatch({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        aria-hidden
        className="inline-block size-3 rounded-full"
        style={
          dashed
            ? { border: `2px dashed ${color}`, backgroundColor: "transparent" }
            : { backgroundColor: color }
        }
      />
      {label}
    </span>
  );
}

/**
 * Every case in the embedding space, projected to 2D. Nearby cases are
 * clinically similar. Played cases are highlighted and open their feedback;
 * dashed regions are the weak-pattern clusters the next case is drawn from.
 */
export function CaseMapView() {
  const navigate = useNavigate();
  const query = useQuery({ queryKey: ["case-map"], queryFn: fetchCaseMap });

  if (query.isPending) {
    return <Skeleton className="h-[340px] w-full rounded-xl sm:h-[460px]" />;
  }

  if (query.isError) {
    return <p className="text-sm text-muted-foreground">{query.error.message}</p>;
  }

  const map = query.data;

  if (map.mode === "unavailable" || map.points.length === 0) {
    return (
      <p data-testid="case-map" className="text-sm text-muted-foreground">
        The case map appears once case embeddings have been computed.
      </p>
    );
  }

  const points: PointDatum[] = map.points.map((point) => ({ ...point, kind: "point" }));
  const unplayed = points.filter((point) => point.sessions.length === 0);
  const played = points.filter((point) => point.sessions.length > 0);
  const domainX = domainOf(map.points.map((point) => point.x));
  const domainY = domainOf(map.points.map((point) => point.y));
  const focus: FocusDatum[] = map.focus.map((item) => ({
    ...item,
    kind: "focus",
    spanX: domainX[1] - domainX[0],
    spanY: domainY[1] - domainY[0],
  }));
  const labels: LabelDatum[] = map.groups.map((group) => ({ ...group, kind: "label" }));

  const openPoint = (datum: unknown) => {
    const point = (datum as { payload?: Datum } | undefined)?.payload;
    const session = point?.kind === "point" ? point.sessions.find((item) => item.status === "ended") : undefined;

    if (session) {
      navigate({ to: "/session/$sessionId/feedback", params: { sessionId: session.sessionId } });
    }
  };

  return (
    <div data-testid="case-map" className="space-y-3">
      <ChartContainer config={config} className="aspect-auto h-[340px] w-full sm:h-[460px]">
        <ScatterChart margin={{ top: 16, right: 40, bottom: 16, left: 40 }}>
          <XAxis type="number" dataKey="x" domain={domainX} hide />
          <YAxis type="number" dataKey="y" domain={domainY} hide />
          <ZAxis zAxisId="points" type="number" range={[64, 64]} />
          <Tooltip content={<MapTooltip />} cursor={false} isAnimationActive={false} />
          <Scatter
            name="Focus area"
            data={focus}
            zAxisId="points"
            shape={(props: ShapeProps) => <FocusShape {...props} />}
            isAnimationActive={false}
          />
          <Scatter
            name="Not played yet"
            data={unplayed}
            zAxisId="points"
            shape={PointShape}
            isAnimationActive={false}
          />
          <Scatter
            name="Played"
            data={played}
            zAxisId="points"
            shape={PointShape}
            onClick={openPoint}
            isAnimationActive={false}
          />
          <Scatter
            name="Groups"
            data={labels}
            zAxisId="points"
            shape={LabelShape}
            isAnimationActive={false}
          />
        </ScatterChart>
      </ChartContainer>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <LegendSwatch color="var(--map-played)" label={`Played (${played.length})`} />
        <LegendSwatch color="var(--map-unplayed)" label={`Not played yet (${unplayed.length})`} />
        <LegendSwatch color="var(--map-focus)" label="Focus area" dashed />
      </div>

      <div className="text-sm">
        {map.mode === "exploration" ? (
          <p className="text-muted-foreground">
            No weak areas yet. The next case is drawn away from what you played recently, so you
            explore the map.
          </p>
        ) : (
          <ul data-testid="case-map-focus" className="space-y-1">
            {map.focus.map((item, index) => (
              <li key={item.patterns.join("|")} className="flex gap-2">
                <span className="shrink-0 font-medium tabular-nums">
                  {Math.round(item.share * 100)}%
                </span>
                <span className="text-muted-foreground">
                  Focus {index + 1}: {patternList(item.patterns)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
