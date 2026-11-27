import { Link, Outlet, createRootRoute } from "@tanstack/react-router";

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b">
        <nav className="mx-auto flex max-w-4xl gap-4 p-4 text-sm">
          <Link to="/" activeProps={{ className: "font-semibold underline" }}>
            Patients
          </Link>
          <Link to="/dashboard" activeProps={{ className: "font-semibold underline" }}>
            Dashboard
          </Link>
        </nav>
      </header>
      <main className="mx-auto max-w-4xl p-4">
        <Outlet />
      </main>
    </div>
  );
}
