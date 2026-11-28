import { createFileRoute } from "@tanstack/react-router";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Colloquium Medicum</CardTitle>
        <CardDescription>Train patient conversations with simulated patients.</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground">
          The training view is being built. Cases, personas and feedback are already defined in the
          API.
        </p>
      </CardContent>
    </Card>
  );
}
