/**
 * A tiny UI-only signal: "this channel was just struck by hand" (keyboard or
 * a click). The channel rack listens so a hit is visible as well as audible.
 * Sequenced hits are derived from the transport position instead.
 */
const HIT_EVENT = 'beatlab:hit';

export function emitHit(channelId: string): void {
  window.dispatchEvent(new CustomEvent<string>(HIT_EVENT, { detail: channelId }));
}

export function onHit(listener: (channelId: string) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<string>).detail);
  window.addEventListener(HIT_EVENT, handler);
  return () => window.removeEventListener(HIT_EVENT, handler);
}
