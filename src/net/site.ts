import { og } from '@opengamehq/sdk';

/**
 * The page around the game. On OpenGame it carries invites and has its own mute and pause.
 * Anywhere else all of this does nothing, and rooms use a plain #CODE link.
 */
const ready = og.init().catch(() => {});

/** The room code of the invite this page was opened from. Waits a few seconds at most, and not at all outside a frame. */
export async function invitedTo() {
  await ready;
  return og.invite.code ?? '';
}

/** The game's own address does not carry a code on OpenGame, so its page's link comes first. */
export const roomLink = (code: string) => og.invite.link(code) ?? `${location.origin}${location.pathname}#${code}`;

export function followSite(on: { pause: (paused: boolean) => void; mute: (muted: boolean) => void }) {
  og.onPause(on.pause);
  og.audio.onHostMute(on.mute);
}

/** The player can act now. */
export const playable = () => og.ready();
