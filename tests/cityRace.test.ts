import { it } from 'vitest';
import { fullRace } from './fullRace';

it('Lantern Bay: finishes three laps of 65 to 90 seconds with six racers, few resets and a fair order', () => fullRace('city'), 60000);
