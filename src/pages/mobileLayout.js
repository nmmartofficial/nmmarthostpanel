export const labels = {
  "hero": "Banner slider",
  "categories": "Shop by Category",
  "brands": "Shop by Brand",
  "deals": "Top Deals",
  "bestsellers": "Best Sellers / Store Picks",
  "promo": "Special offer banner",
  "new": "New Arrivals",
  "budget": "Budget Store",
  "recommended": "Recommended for You",
  "recent": "Recently Viewed",
  "all": "All Products",
  "footer": "Store footer"
};
export const defaults = Object.keys(labels);
export function moveSection(items, index, delta) {
  const next = [...items];
  if (index + delta < 0 || index + delta >= items.length) return next;
  const [item] = next.splice(index,1);
  next.splice(index + delta,0,item);
  return next;
}
export function isLayout(value) {
  return Array.isArray(value?.sections) && value.sections.length === defaults.length &&
    defaults.every(k => value.sections.includes(k)) && Array.isArray(value.hidden) &&
    value.hidden.length < defaults.length && value.hidden.every(k => defaults.includes(k));
}
