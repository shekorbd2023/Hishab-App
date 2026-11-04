// Shown instantly while the next page loads on the server (route loading.tsx files use it),
// so a click always gives feedback instead of a frozen screen.
export default function PageLoading({ pane = false }: { pane?: boolean }) {
  return (
    <div className={"pl-wrap" + (pane ? " pl-pane" : "")} role="status" aria-live="polite" aria-label="Loading">
      <div className="pl-bar" />
      <div className="pl-head"><span className="pl-sk" style={{ width: 180, height: 22 }} /><span className="pl-sk" style={{ width: 110, height: 34 }} /></div>
      {!pane && (
        <div className="pl-tiles">
          {[0, 1, 2, 3].map((i) => <span key={i} className="pl-sk pl-tile" />)}
        </div>
      )}
      <div className="pl-card">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="pl-row"><span className="pl-sk" style={{ width: `${40 + ((i * 17) % 35)}%` }} /><span className="pl-sk" style={{ width: 70 }} /></div>
        ))}
      </div>
    </div>
  );
}
