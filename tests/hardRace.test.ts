import { it } from 'vitest';
import { fullRace } from './fullRace';

// Shortcuts make for quicker laps than the road alone allows.
it('Lantern Bay, hard: three full laps, shortcuts and all', () => fullRace('city', 'hard', 48), 60000);
it('Emberfall, hard: three full laps, shortcuts and all', () => fullRace('ember', 'hard', 48), 60000);
it('Coral Run, hard: three full laps, shortcuts and all', () => fullRace('coral', 'hard', 48), 60000);
it('Frosthollow, hard: three full laps, shortcuts and all', () => fullRace('frost', 'hard', 48), 60000);
