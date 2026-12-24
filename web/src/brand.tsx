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
  bell: <path d="M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4"/>,
  settings: <path d="M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5a2.5 2.5 0 110 5 2.5 2.5 0 010-5zM8 14.5a2.5 2.5 0 110 5 2.5 2.5 0 010-5z"/>,
  more: <path d="M4 6h16M4 12h16M4 18h16"/>,
};
const routes: Record<string, keyof typeof icons> = {
  "/dashboard":"dash", "/inventory":"inv", "/transfers":"stock", "/patients":"pat",
  "/eye-exams":"exam", "/analytics":"analytics", "/jobs":"orders", "/checkout":"pos",
  "/shifts":"shift", "/owner-alerts":"bell", "/appointments":"shift", "/settings":"settings",
  "/staff-records":"pat", "/sync":"settings", "/performance":"analytics",
  "/my-attendance":"shift", "/sales":"pos", more:"more",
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

const products = {
  round: <><circle cx="15" cy="19" r="11"/><circle cx="41" cy="19" r="11"/><path d="M26 17q2-2 4 0M4 15L1 11M52 15l3-4"/></>,
  lens: <><circle cx="19" cy="18" r="14"/><circle cx="37" cy="18" r="14"/><path d="M12 12q3-4 8-4"/></>,
  cl: <><path d="M8 20a20 12 0 0140 0z"/><path d="M12 26h32"/></>,
  drop: <><path d="M28 3c7 9 10 14 10 19a10 10 0 01-20 0c0-5 3-10 10-19z"/></>,
  case: <><rect x="4" y="9" width="48" height="20" rx="6"/><path d="M4 19h48M26 15h4v8h-4z"/></>,
};
export function ProductIcon({category}:{category:string}) {
  const shape = category === "Frames" ? products.round : category === "Lenses" ? products.lens :
    category === "Contacts" ? products.cl : category === "Solutions" ? products.drop : products.case;
  return <svg viewBox="0 0 56 36" width="44" height="28" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shape}</svg>;
}
