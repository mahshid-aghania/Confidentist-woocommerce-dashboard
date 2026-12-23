// Skeleton while the schedule feed loads (never shown as an empty calendar).
export default function Loading() {
  const bar = (w: string, h = 12) => <div style={{ width: w, height: h, borderRadius: 6, background: "var(--cd-line-soft)" }} />;
  return (
    <div aria-busy="true" aria-label="Loading course schedule">
      <div style={{ background: "var(--cd-surface)", border: "1px solid var(--cd-line)", borderRadius: 16, padding: 22, display: "flex", flexDirection: "column", gap: 16 }} className="animate-pulse">
        {bar("220px", 20)}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 10 }}>
          {Array.from({ length: 5 }, (_, i) => <div key={i} style={{ height: 72, borderRadius: 12, background: "var(--cd-surface-2)", border: "1px solid var(--cd-line-soft)" }} />)}
        </div>
        {bar("40%", 28)}
        <div style={{ height: 520, borderRadius: 12, border: "1px solid var(--cd-line)", background: "repeating-linear-gradient(to bottom, var(--cd-surface) 0 49px, var(--cd-line-soft) 49px 50px)" }} />
      </div>
    </div>
  );
}
