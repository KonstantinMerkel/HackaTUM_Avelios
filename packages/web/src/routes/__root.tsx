import { Link, Outlet, createRootRoute } from "@tanstack/react-router";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  return (
    <div className="app-shell min-h-screen bg-background text-foreground">
      <header className="app-header">
        <div className="app-header-inner mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 p-4">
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
      <main className="app-content mx-auto max-w-4xl p-4">
        <Outlet />
      </main>
    </div>
  );
}
