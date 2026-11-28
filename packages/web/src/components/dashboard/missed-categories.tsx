import type { DashboardMissedCategory } from "@app/shared";
import { missedCategorySentence } from "./metrics";

export function MissedCategories({ categories }: { categories: DashboardMissedCategory[] }) {
  return (
    <div data-testid="missed-categories" className="space-y-4">
      {categories.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          No checklist category stands out as frequently missed.
        </p>
      ) : (
        categories.map((category) => (
          <div key={category.category} className="space-y-1.5">
            <p className="text-sm">{missedCategorySentence(category.category, category.coverageRate)}</p>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
              role="img"
              aria-label={`${category.category}: ${Math.round(category.coverageRate)}% coverage`}
            >
              <div
                className="h-full rounded-full bg-chart-2"
                style={{ width: `${category.coverageRate}%` }}
              />
            </div>
          </div>
        ))
      )}
    </div>
  );
}
