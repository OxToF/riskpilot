// Shared frame for the privacy and terms pages.
export function Legal({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="wrap legal">
      <p><a href="/">← RiskPilot</a></p>
      <h1>{title}</h1>
      <p className="muted small">Last updated {updated}</p>
      {children}
    </main>
  );
}
