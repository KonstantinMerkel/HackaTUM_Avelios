import { createFileRoute } from "@tanstack/react-router";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

export const Route = createFileRoute("/dashboard")({
  component: DashboardPage,
});

const sampleData = [
  { minute: 0, fulfillment: 0 },
  { minute: 5, fulfillment: 12 },
  { minute: 10, fulfillment: 25 },
  { minute: 15, fulfillment: 41 },
  { minute: 20, fulfillment: 58 },
  { minute: 25, fulfillment: 72 },
  { minute: 30, fulfillment: 86 },
  { minute: 35, fulfillment: 100 },
];

const chartConfig = {
  fulfillment: {
    label: "Fulfillment",
    color: "var(--chart-1)",
  },
} satisfies ChartConfig;

function DashboardPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Feedback dashboard</CardTitle>
        <CardDescription>
          Sample data: fulfillment over session time. Cumulative percent of session goals
          found, from 0 to 100.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer config={chartConfig} className="aspect-auto h-80 w-full">
          <LineChart data={sampleData} margin={{ left: 8, right: 16, top: 8, bottom: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="minute"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              tickFormatter={(value: number) => `${value}m`}
            />
            <YAxis
              domain={[0, 100]}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value: number) => `${value}%`}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Line
              dataKey="fulfillment"
              type="monotone"
              stroke="var(--color-fulfillment)"
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
