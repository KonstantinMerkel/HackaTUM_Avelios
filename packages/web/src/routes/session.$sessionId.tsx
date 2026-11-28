import { Outlet, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/session/$sessionId")({
  component: SessionLayout,
});

function SessionLayout() {
  return <Outlet />;
}
