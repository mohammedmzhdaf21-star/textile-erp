export const SHOP_LIVE_EVENT = 'shop-live';

const shopChannel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('textile-erp-shop') : null;

shopChannel?.addEventListener('message', () => {
  window.dispatchEvent(new Event(SHOP_LIVE_EVENT));
});

export function publishLocalShopAction() {
  window.dispatchEvent(new Event(SHOP_LIVE_EVENT));
  shopChannel?.postMessage({ type: 'shop-live', at: Date.now() });
}
