import { Link, Outlet, createRootRoute, useRouterState } from "@tanstack/react-router";
import { cn } from "cn";

export const Route = createRootRoute({
  component: RootLayout,
});

/** Pages that use the wide layout; everything else keeps the reading width. */
const WIDE_PATHS = new Set(["/dashboard"]);

function RootLayout() {
  const wide = useRouterState({ select: (state) => WIDE_PATHS.has(state.location.pathname) });
  const width = wide ? "max-w-7xl" : "max-w-4xl";

  return (
    <div className="app-shell min-h-screen bg-background text-foreground">
      <header className="app-header">
        <div className={cn("app-header-inner mx-auto flex flex-wrap items-center justify-between gap-3 p-4", width)}>
          <Link to="/" className="app-name no-underline">
            Colloquium Medicum
          </Link>
          <nav className="app-navigation flex gap-1 text-sm">
            <Link to="/" activeProps={{ className: "font-semibold underline" }}>
              Train
            </Link>
            <Link to="/dashboard" activeProps={{ className: "font-semibold underline" }}>
              Dashboard
            </Link>
          </nav>
        </div>
      </header>
      <main className={cn("app-content mx-auto p-4", width)}>
        <Outlet />
      </main>
    </div>
  );
}
