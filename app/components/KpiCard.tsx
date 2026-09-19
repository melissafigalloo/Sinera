import type { Kpi } from "./mock";

const TREND_ARROW: Record<Kpi["trend"], string> = {
  up: "▲",
  down: "▼",
  flat: "—",
};

export default function KpiCard({ kpi }: { kpi: Kpi }) {
  return (
    <article className={`kpi-card kpi-${kpi.variant}`}>
      <div className="kpi-label">{kpi.label}</div>
      <div className="kpi-value">{kpi.value}</div>
      <div className={`kpi-delta ${kpi.trend}`}>
        <span aria-hidden="true">{TREND_ARROW[kpi.trend]}</span>
        {kpi.delta}
      </div>
      <div className="kpi-meta">{kpi.meta}</div>
    </article>
  );
}