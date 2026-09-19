import { REVENUE_TREND } from "./mock";

/** Bar chart rendered with pure CSS/SVG — no chart library dependency. */
export default function TrendChart() {
  const max = Math.max(...REVENUE_TREND.map((point) => point.revenue));
  const points = REVENUE_TREND.map((point, index) => ({
    ...point,
    height: max > 0 ? Math.round((point.revenue / max) * 100) : 0,
    index,
  }));

  return (
    <section className="panel">
      <div className="panel-title">
        <h2>Revenue Trend</h2>
        <span className="panel-sub">Monthly recognized revenue ($K)</span>
      </div>
      <div className="bar-chart" role="img" aria-label="Monthly revenue trend">
        {points.map((point) => (
          <div key={point.label} className="bar-column" title={`${point.label}: $${point.revenue}K`}>
            <div className="bar" style={{ height: `${point.height}%` }} />
            <span className="bar-label">{point.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}