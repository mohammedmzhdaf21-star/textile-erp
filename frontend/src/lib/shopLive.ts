import { useEffect, useRef } from 'react';
import api from './api';

export const SHOP_LIVE_EVENT = 'shop-live';

export function useShopLive(onChange: () => void) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const run = () => onChangeRef.current();
    window.addEventListener(SHOP_LIVE_EVENT, run);
    return () => window.removeEventListener(SHOP_LIVE_EVENT, run);
  }, []);
}

let watching = false;

export function startShopLive() {
  if (watching) return;
  watching = true;
  let last = -1;
  let seen = false;
  const tick = async () => {
    if (!localStorage.getItem('accessToken')) return;
    try {
      const { data } = await api.get<{ revision: number }>('/live');
      if (typeof data.revision !== 'number') return;
      if (seen && data.revision !== last) {
        window.dispatchEvent(new Event(SHOP_LIVE_EVENT));
      }
      seen = true;
      last = data.revision;
    } catch {
      // The next check runs when the phone can reach the shop again.
    }
  };
  window.setInterval(() => {
    void tick();
  }, 2000);
  void tick();
}
