import { BrandMark, PulseIcon, SearchIcon, FlaskIcon, ArenaIcon, BoardIcon, LoopIcon } from "./Icons";

const NAV_ITEMS = [
  { label: "Business Pulse", icon: PulseIcon },
  { label: "Investigation", icon: SearchIcon },
  { label: "Scenario Lab", icon: FlaskIcon },
  { label: "Scenario Arena", icon: ArenaIcon },
  { label: "Decision Board", icon: BoardIcon },
  { label: "Outcomes & Learning", icon: LoopIcon },
];

export default function Sidebar() {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">
          <BrandMark />
        </div>
        <div>
          <div className="brand-name">SINERA</div>
          <div className="brand-tagline">AI Business Scenario Intelligence</div>
        </div>
      </div>

      <nav className="nav" aria-label="Main navigation">
        <div className="nav-label">Workspace</div>
        {NAV_ITEMS.map((item, index) => {
          const ActiveIcon = item.icon;
          return (
            <a key={item.label} href="#/" className={`nav-item${index === 0 ? " active" : ""}`}>
              <span className="nav-icon">
                <ActiveIcon />
              </span>
              {item.label}
            </a>
          );
        })}
      </nav>

      <div className="sidebar-footer">Deterministic core · Convex backend</div>
    </aside>
  );
}