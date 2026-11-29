import type {
  CaseMap,
  CaseMapFocus,
  CaseMapGroupLabel,
  CaseMapPoint,
  DecisionLevel,
} from "@app/shared";
import { cn } from "cn";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { DECISION_COLOR, DECISION_LABEL, OUTCOME_LABEL } from "../outcome";

const config = {
  unplayed: { label: "Not played yet", color: "var(--map-unplayed)" },
  focus: { label: "Focus area", color: "var(--map-focus)" },
} satisfies ChartConfig;

const PADDING = 0.12;
const MARGIN = { top: 16, right: 40, bottom: 16, left: 40 };

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Fitted data bounds, padded and widened by every focus area so none is clipped. */
function boundsOf(map: CaseMap): Bounds {
  const xs = map.points.map((point) => point.x);
  const ys = map.points.map((point) => point.y);

  for (const area of map.focus) {
    xs.push(area.x - area.radius, area.x + area.radius);
    ys.push(area.y - area.radius, area.y + area.radius);
  }

  return {
    minX: Math.min(...xs) - PADDING,
    maxX: Math.max(...xs) + PADDING,
    minY: Math.min(...ys) - PADDING,
    maxY: Math.max(...ys) + PADDING,
  };
}

/**
 * Widen the narrower axis around its centre so both axes share the same
 * pixels per map unit. Recharts must not nice these domains, or the spans
 * drift apart again.
 */
function uniformDomains(bounds: Bounds, plotWidth: number, plotHeight: number) {
  const spanX = Math.max(bounds.maxX - bounds.minX, 1e-3);
  const spanY = Math.max(bounds.maxY - bounds.minY, 1e-3);
  const scale = Math.max(spanX / plotWidth, spanY / plotHeight);
  const width = scale * plotWidth;
  const height = scale * plotHeight;
  const centreX = (bounds.minX + bounds.maxX) / 2;
  const centreY = (bounds.minY + bounds.maxY) / 2;

  return {
    domainX: [centreX - width / 2, centreX + width / 2] as [number, number],
    domainY: [centreY - height / 2, centreY + height / 2] as [number, number],
    scale,
  };
}

/** Plot area size: the chart container's box minus the ScatterChart margin. */
function usePlotSize() {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    if (!element || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(() => {
      const rect = element.getBoundingClientRect();
      const width = rect.width - MARGIN.left - MARGIN.right;
      const height = rect.height - MARGIN.top - MARGIN.bottom;

      if (width <= 0 || height <= 0) {
        return;
      }

      setSize((previous) =>
        previous && Math.abs(previous.width - width) < 1 && Math.abs(previous.height - height) < 1
          ? previous
          : { width, height },
      );
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return [setElement, size] as const;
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

type FocusDatum = CaseMapFocus & { kind: "focus"; radiusPx: number };
type PointDatum = CaseMapPoint & { kind: "point" };
type LabelDatum = CaseMapGroupLabel & { kind: "label" };
type Datum = FocusDatum | PointDatum | LabelDatum;

interface ShapeProps {
  cx?: number;
  cy?: number;
  payload?: Datum;
}

/** What a point shows: its latest session's clinical decision, or its play state. */
type MarkKind = DecisionLevel | "pending" | "unplayed";

function markKind(point: CaseMapPoint): MarkKind {
  const latest = point.sessions[0];
  if (!latest) {
    return "unplayed";
  }
  return latest.decisionLevel ?? "pending";
}

/**
 * Colour carries the clinical decision (diagnosis and next steps) and the
 * shape repeats it, so the map never relies on colour alone: circle good,
 * diamond mixed, crossed circle poor or missing, hollow ring in progress.
 */
function OutcomeMark({ kind, cx, cy }: { kind: MarkKind; cx: number; cy: number }) {
  if (kind === "unplayed") {
    return <circle cx={cx} cy={cy} r={4} fill="var(--map-unplayed)" stroke="var(--card)" strokeWidth={2} />;
  }

  if (kind === "pending") {
    return <circle cx={cx} cy={cy} r={5} fill="var(--card)" stroke="var(--muted-foreground)" strokeWidth={2} />;
  }

  const color = DECISION_COLOR[kind];

  if (kind === "mixed") {
    return (
      <path
        d={`M ${cx} ${cy - 8} L ${cx + 8} ${cy} L ${cx} ${cy + 8} L ${cx - 8} ${cy} Z`}
        fill={color}
        stroke="var(--card)"
        strokeWidth={2}
      />
    );
  }

  if (kind === "poor") {
    return (
      <g>
        <circle cx={cx} cy={cy} r={7} fill={color} stroke="var(--card)" strokeWidth={2} />
        <path
          d={`M ${cx - 3} ${cy - 3} L ${cx + 3} ${cy + 3} M ${cx + 3} ${cy - 3} L ${cx - 3} ${cy + 3}`}
          stroke="var(--card)"
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      </g>
    );
  }

  return <circle cx={cx} cy={cy} r={7} fill={color} stroke="var(--card)" strokeWidth={2} />;
}

function PointShape({ cx = 0, cy = 0, payload }: ShapeProps) {
  if (!payload || payload.kind !== "point") {
    return null;
  }

  const kind = markKind(payload);

  return (
    <g style={{ cursor: kind === "unplayed" ? "default" : "pointer" }}>
      {/* Larger invisible hit target than the visible mark. */}
      <circle cx={cx} cy={cy} r={11} fill="transparent" />
      <OutcomeMark kind={kind} cx={cx} cy={cy} />
    </g>
  );
}

/** Radius comes from the uniform map scale, so the area stays a circle. */
function FocusShape({ cx = 0, cy = 0, payload }: ShapeProps) {
  if (!payload || payload.kind !== "focus") {
    return null;
  }

  return (
    <circle
      cx={cx}
      cy={cy}
      r={Math.max(18, payload.radiusPx)}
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
          {datum.sessions.length > 0 ? (
            <ul className="mt-1 space-y-0.5">
              {datum.sessions.map((session, index) => (
                <li key={session.sessionId}>
                  {index === 0 ? "Latest: " : ""}
                  {session.decisionLevel && session.outcome
                    ? `${DECISION_LABEL[session.decisionLevel]} (${OUTCOME_LABEL[session.outcome].toLowerCase()})`
                    : "In progress or not scored yet"}
                </li>
              ))}
            </ul>
          ) : null}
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

function LegendMark({ kind, label }: { kind: MarkKind; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <svg aria-hidden width={18} height={18} viewBox="0 0 18 18" className="shrink-0">
        <OutcomeMark kind={kind} cx={9} cy={9} />
      </svg>
      {label}
    </span>
  );
}

/**
 * Every case in the embedding space, projected to 2D. Nearby cases are
 * clinically similar. Played cases are highlighted and open their feedback;
 * dashed regions are the weak-pattern clusters the next case is drawn from.
 */
export function CaseMapView({ fill = false }: { fill?: boolean } = {}) {
  const navigate = useNavigate();
  const query = useQuery({ queryKey: ["case-map"], queryFn: fetchCaseMap });
  const [plotRef, plotSize] = usePlotSize();

  if (query.isPending) {
    return (
      <Skeleton
        className={cn("h-[340px] w-full rounded-xl sm:h-[460px]", fill && "lg:h-full lg:min-h-0")}
      />
    );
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
  const countKind = (kind: MarkKind) => points.filter((point) => markKind(point) === kind).length;
  const domains = plotSize ? uniformDomains(boundsOf(map), plotSize.width, plotSize.height) : null;
  const focus: FocusDatum[] = domains
    ? map.focus.map((item) => ({ ...item, kind: "focus", radiusPx: item.radius / domains.scale }))
    : [];
  const labels: LabelDatum[] = map.groups.map((group) => ({ ...group, kind: "label" }));

  const openPoint = (datum: unknown) => {
    const point = (datum as { payload?: Datum } | undefined)?.payload;
    const session = point?.kind === "point" ? point.sessions.find((item) => item.status === "ended") : undefined;

    if (session) {
      navigate({ to: "/session/$sessionId/feedback", params: { sessionId: session.sessionId } });
    }
  };

  return (
    <div
      data-testid="case-map"
      className={cn("space-y-3", fill && "lg:flex lg:h-full lg:min-h-0 lg:flex-col lg:space-y-3")}
    >
      {/* With fill, the map takes the height its panel leaves on large screens. */}
      <ChartContainer
        ref={plotRef}
        config={config}
        className={cn(
          "aspect-auto h-[340px] w-full sm:h-[460px]",
          fill && "lg:h-auto lg:min-h-[260px] lg:flex-1",
        )}
      >
        {domains ? (
          <ScatterChart margin={MARGIN}>
            <XAxis
              type="number"
              dataKey="x"
              domain={domains.domainX}
              allowDataOverflow
              niceTicks="none"
              hide
            />
            <YAxis
              type="number"
              dataKey="y"
              domain={domains.domainY}
              allowDataOverflow
              niceTicks="none"
              hide
            />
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
        ) : null}
      </ChartContainer>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <LegendMark kind="good" label={`Good decision (${countKind("good")})`} />
        <LegendMark kind="mixed" label={`Partly right (${countKind("mixed")})`} />
        <LegendMark kind="poor" label={`Poor or none (${countKind("poor")})`} />
        {countKind("pending") > 0 ? (
          <LegendMark kind="pending" label={`In progress (${countKind("pending")})`} />
        ) : null}
        <LegendMark kind="unplayed" label={`Not played yet (${unplayed.length})`} />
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
