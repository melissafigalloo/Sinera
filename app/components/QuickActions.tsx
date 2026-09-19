import { QUICK_ACTIONS } from "./mock";

export default function QuickActions() {
  return (
    <section className="quick-actions" aria-label="Quick actions">
      {QUICK_ACTIONS.map((action) => (
        <button key={action.title} type="button" className="action-button">
          <span className="action-title">{action.title}</span>
          <span className="action-hint">{action.hint}</span>
        </button>
      ))}
    </section>
  );
}