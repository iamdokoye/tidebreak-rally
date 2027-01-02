import type { SaveSlot } from '@opengamehq/sdk/saves';
import { cleanSave, joinSaves, type Save } from '../ui/save';
import { loadOwner, saveOwner } from '../ui/profile';

/** The progress on this device. `all` means the save is another player's, and nothing of the old may stay. */
export interface Local {
  read(): Save;
  write(save: Save, all: boolean): void;
}

/** Keeps this device and the player's save on OpenGame the same. */
export class CloudSync {
  private loaded = false;
  private loading: Promise<void> | null = null;

  /** `account` is the signed-in player's id, or '' for a guest. */
  constructor(private slot: Pick<SaveSlot<Save>, 'load' | 'save' | 'onReplace'>, private account: () => string, private local: Local) {
    slot.onReplace((save) => this.take(save?.data));
  }

  /** Brings in the save. When there is no telling whether there is one, nothing is sent until there is. */
  load(): Promise<void> {
    return (this.loading ??= this.slot
      .load()
      .then((result) => {
        if (result.ok) this.take(result.value?.data);
      })
      .finally(() => (this.loading = null)));
  }

  /** Something worth keeping has changed. */
  keep() {
    if (this.loaded) this.slot.save(this.local.read());
    else void this.load();
  }

  private take(data: unknown) {
    this.loaded = true;
    const account = this.account();
    const owner = loadOwner();
    // What a guest won goes to the account they sign in to. What one account won never goes to the next.
    const other = owner !== '' && owner !== account;
    const theirs = cleanSave(data);
    const now = other ? theirs : joinSaves(this.local.read(), theirs);
    saveOwner(account);
    this.local.write(now, other);
    // After the SDK is done handing this one over.
    if (JSON.stringify(now) !== JSON.stringify(theirs)) queueMicrotask(() => this.keep());
  }
}
