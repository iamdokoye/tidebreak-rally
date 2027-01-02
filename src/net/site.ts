import { og } from '@opengamehq/sdk';
import { saves } from '@opengamehq/sdk/saves';
import { CloudSync, type Local } from './cloud';
import { joinSaves, SAVE_FORMAT, type Save } from '../ui/save';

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

/** Progress that follows a player between devices. Null anywhere but on OpenGame: there it stays in this browser. */
export async function openCloud(local: Local): Promise<CloudSync | null> {
  await ready;
  if (!og.capabilities.includes('saves')) return null;
  const slot = saves.slot<Save>('main', { version: SAVE_FORMAT, upgrade: (data) => data, merge: joinSaves });
  return new CloudSync(slot, () => (og.player.signedIn ? og.player.id ?? '' : ''), local);
}
