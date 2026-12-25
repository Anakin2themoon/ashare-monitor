// Venues whose rates and history the site compares.
export const ACTIVE_VENUES=['Binance','trade.xyz'];
export const isActiveVenue=venue=>ACTIVE_VENUES.includes(venue);
// Sources the health page reports. Bitget is a price fallback without its own comparison.
// The Worker and scripts/check-data-load.mjs both read this list.
export const COLLECTOR_SOURCES=['Binance','Bitget','trade.xyz','长桥'];
