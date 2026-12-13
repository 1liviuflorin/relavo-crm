export default function Loading() {
  return (<div aria-busy="true" aria-label="Se încarcă" className="space-y-4"><div className="skeleton h-8 w-56" />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-28" style={{ animationDelay: `${i * 90}ms` }} />)}</div>
    <div className="grid gap-3 lg:grid-cols-3"><div className="skeleton h-72 lg:col-span-2" /><div className="skeleton h-72" /></div></div>);
}
