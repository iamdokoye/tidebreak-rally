import { it } from 'vitest';
import { fullRace } from './fullRace';

it('Emberfall: finishes three laps of 60 to 90 seconds with eight racers, few resets and a fair order', () => fullRace('ember'), 60000);
