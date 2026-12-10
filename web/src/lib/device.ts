import { LIMITS } from '@notes/shared';

const KEY = 'notes.device';

/** A first guess from the browser, e.g. "Windows PC" or "iPhone". Renamed in the sidebar. */
function guess(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/Mac OS X/.test(ua)) return 'Mac';
  if (/Linux/.test(ua)) return 'Linux PC';
  return 'This browser';
}

export function getDeviceName(): string {
  try {
    return localStorage.getItem(KEY) || guess();
  } catch {
    return guess();
  }
}

export function setDeviceName(name: string): void {
  const clean = name.trim().slice(0, LIMITS.deviceName);
  try {
    if (clean) localStorage.setItem(KEY, clean);
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: keep the guess */
  }
}
