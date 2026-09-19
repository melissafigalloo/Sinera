import { REGIONAL_PERFORMANCE } from "./mock";

export default function RegionalPerformance() {
  const max = Math.max(...REGIONAL_PERFORMANCE.map((region) => region.revenue));
  const total = REGIONAL_PERFORMANCE.reduce((sum, region) => sum + region.revenue, 0);

  return (
    <section className="panel">
      <div className="panel-title">
        <h2>Regional Performance</h2>
        <span className="panel-sub">Revenue by region ($K)</span>
      </div>
      {REGIONAL_PERFORMANCE.map((region) => {
        const share = total > 0 ? (region.revenue / total) * 100 : 0;
        const width = max > 0 ? Math.round((region.revenue / max) * 100) : 0;
        return (
          <div key={region.region} className="region-row">
            <span className="region-name">{region.region}</span>
            <div className="region-track">
              <div className="region-fill" style={{ width: `${width}%` }} />
            </div>
            <span className="region-value">${region.revenue}K</span>
            <span className={`region-change ${region.change >= 0 ? "up" : "down"}`}>
              {region.change >= 0 ? "+" : ""}
              {region.change.toFixed(1)}%
            </span>
            <span className="panel-sub" style={{ width: 64, textAlign: "right" }}>
              {share.toFixed(1)}%
            </span>
          </div>
        );
      })}
    </section>
  );
}