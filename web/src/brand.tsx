// Paths from optical-system-demo.html.
const icons = {
  dash: <><path d="M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-4H4z"/></>,
  pos: <><path d="M6 7h12l-1 13H7zM9 7a3 3 0 016 0"/></>,
  inv: <><path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8"/></>,
  stock: <><path d="M4 8h13l-3-3M20 16H7l3 3"/></>,
  pat: <><circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/></>,
  exam: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></>,
  orders: <><path d="M5 4h14v17H5zM9 4v3h6V4M9 12h6M9 16h4"/></>,
  analytics: <><path d="M4 20V11M10 20V4M16 20v-6M22 20H2"/></>,
  shift: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  arrow: <><path d="M4 12h15M13 6l6 6-6 6"/></>,
  bell: <path d="M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4"/>,
  more: <path d="M4 6h16M4 12h16M4 18h16"/>,
};
const routes: Record<string, keyof typeof icons> = {
  "/dashboard":"dash", "/inventory":"inv", "/transfers":"stock", "/patients":"pat",
  "/handoffs":"exam", "/analytics":"analytics", "/jobs":"orders", "/checkout":"pos",
  "/shifts":"shift", "/owner-alerts":"bell", "/appointments":"shift", "/branches":"inv",
  "/staff-records":"pat", "/access":"pat", "/sync":"stock", "/performance":"analytics",
  "/clinical-admin":"exam", "/sales":"pos", more:"more",
};
export function Icon({ path }: { path: string }) {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[routes[path] ?? "orders"]}</svg>;
}
export function Brand() {
  return <div className="mark"><svg width="30" height="30" viewBox="0 0 46 46" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
    <circle cx="23" cy="23" r="20"/><circle cx="23" cy="23" r="11" opacity=".55"/><circle cx="23" cy="23" r="4" fill="currentColor" stroke="none"/>
  </svg>Your Optical Co.</div>;
}
