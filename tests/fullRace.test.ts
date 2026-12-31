import { it } from 'vitest';
import { fullRace } from './fullRace';

it('Coral Run: finishes three laps of 60 to 90 seconds with six racers, few resets and a fair order', () => fullRace('coral'), 60000);
