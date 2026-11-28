import { createFileRoute } from "@tanstack/react-router";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const Route = createFileRoute("/dashboard")({
  component: DashboardPage,
});

function DashboardPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Feedback dashboard</CardTitle>
        <CardDescription>Trends across your training sessions.</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground">
          The dashboard is being built on top of GET /api/dashboard.
        </p>
      </CardContent>
    </Card>
  );
}
