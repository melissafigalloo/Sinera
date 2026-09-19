import StatusIndicator from "./StatusIndicator";

export default function Header({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header className="header">
      <div>
        <h1>{title}</h1>
        {subtitle ? <div className="header-sub">{subtitle}</div> : null}
      </div>
      <div className="header-actions">
        <StatusIndicator />
      </div>
    </header>
  );
}