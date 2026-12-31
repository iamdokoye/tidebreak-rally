# Championship and maps: plan

Seven themes. Twelve stages each, then a boss. 84 stages and 7 boss races. Everything is original: Beach Buggy Racing is a reference for depth and pacing, never for its maps, names, cars or characters.

## How the championship works

- Clearing a stage opens the next. Clearing all twelve opens the boss. Beating the boss opens the next theme.
- Every stage has one requirement that must be met to clear it, shown before the race and counted on screen during it.
- Up to three stars: cleared, cleared and finished in the top three, cleared and won. Stars are for replaying; they never block the way forward.
- Progress is saved in the browser on this device, as there are no accounts. Clearing site data loses it.
- All eight cars stay open from the start. Bosses give paint jobs and drivers, not power, so rooms stay fair.
- Stages last one to three laps. Computer drivers go from easy in theme 1 to hard in theme 7.

## The twelve stages of a theme

The pattern repeats; the numbers grow from theme 1 to theme 7.

| Stage | Requirement | Theme 1 | Theme 7 |
|---|---|---|---|
| 1 | Finish in the top places | Top 5 | Top 2 |
| 2 | Use boost a number of times | 3 | 10 |
| 3 | Hold drifts for a total time | 8 s | 40 s |
| 4 | Knock out rivals with items | 2 | 8 |
| 5 | Beat a time, alone on the track | Gentle | Tight |
| 6 | Finish well without being hit more than allowed | 4 hits | 1 hit |
| 7 | Collect air time from jumps | 5 s | 20 s |
| 8 | Elimination: last place drops out every 25 s | Survive 4 rounds | Win |
| 9 | One long drift without letting go | 2 s | 5 s |
| 10 | Knock out one marked rival, and beat them | Once | Three times |
| 11 | Win with one item type only | Disc | EMP |
| 12 | Win outright | Easy | Hard |
| Boss | One against one, three laps | | |

## The seven themes and bosses

| # | Theme | The place | What only this theme does | Boss and their trick |
|---|---|---|---|---|
| 1 | Coral Run (rebuilt) | Dunes, sea cave, shipwreck | Tide rises each lap and floods the low line | Old Barnacle, a salvage diver: drops wreckage |
| 2 | Lantern Bay (rebuilt) | Harbour city at dusk | Trams cross the road; route through a night market | Madame Volt, a tram driver: cuts the street lights |
| 3 | Emberfall | Volcano and black glass beaches | Lava closes one road and opens another | Cinder, a smith: leaves burning ground |
| 4 | Frosthollow | Frozen lake, ice caves, ski village | Ice with little grip, avalanche on the last lap | The Plough, a snow driver: throws up a whiteout |
| 5 | Mosswater | Jungle ruins, rope bridges, waterfalls | Tree-top road above, river road below | Root Mother, a keeper: vines pull you back |
| 6 | Redrock Mine | Canyon, mine tunnels, rail bridges | Mine carts on the track, drops between levels | Dynamo Dell, a miner: blasts the road ahead |
| 7 | Skyhook | Storm platform above the clouds | Low gravity parts, wind that shoves you, big falls | The Warden, last year's champion: uses every trick |

## Making the maps deep

What makes our maps feel flat today: one road at one height, land that stays empty beside it, and nothing that moves or changes during a race.

What the reference pictures do that ours do not. These are principles to follow, not things to copy:

- **Narrow roads.** About four or five cars wide. Ours were 18 to 22 m, eight cars wide, which made the cars look like toys and hid their speed.
- **A tall edge right beside the road.** A stone wall with buildings stacked above it, jungle meeting overhead, houses on both sides. The other side opens to a view.
- **Ground that has been driven on.** Deep tyre ruts, footprints and cobbles, with light catching the ridges. Ours is a smooth, even colour.
- **Painted detail on everything.** Every brick, plank and leaf has light edges, dark gaps and wear.
- **Things you could hit.** Barrels, crates, huts and parasols at the roadside, giving the cars a scale.
- **Solid cars.** Full bodywork, tyres nearly half the car's height, dark gaps under the arches, and carried gear such as a spare wheel or fuel can. Drivers have big heads and hats that read from behind.
- **A low, close camera** just above the roofs, with rivals large in the frame.

Each theme gets one large place with **two routes** through it, so 14 tracks, each in two kinds of light or weather. Every route must have:

1. At least 25 m between its lowest and highest point, and one place where the road crosses over itself.
2. Three real choices: a safe line, a quick risky one, and one that opens or closes during the race.
3. One big set piece you remember it by, and one moving hazard that can be read and avoided.
4. Corners built for the new drift: one hairpin, one long sweep, one left-right flick.
5. Close scenery on both sides, so speed is felt, then open views after tight parts.
6. Life: moving water, animals or machines, wind in plants, spectators at the start.

And across the whole game, to lose the toy look: worn and dirty materials instead of flat colour, real scale next to the cars, contact shadows, ruts and tyre marks in soft ground, stones and water thrown at the camera, and engine and tyre sound that follow load and slip.

It has to hold 60 fps on a laptop and 30 on a mid-range phone, as now.

## Order of work

1. Rebuild Coral Run to this standard, as the example for all the others. Stop for feedback. **Built:** village, gorge, climb over its own road, tide creek, crabs, bones, ruts and cobbles. Lantern Bay has the narrower roads, cobbles, stalls and string lights, but not yet its own rebuild. **Still open for Coral Run:** its second route, a second kind of light, and tide that rises lap by lap (it now comes and goes every 64 seconds).
2. Championship: stage list, requirements, counters, saving, with Coral Run's twelve stages and boss. Stop for feedback. **Built, for Lantern Bay as well.** `src/championship/stages.ts` holds the real numbers; they differ from the table above where simulated races showed a goal was out of reach or too easy, and each track has its own order. Smashing things was added as a goal. Some stages run at another hour. Bosses open a driver each; paint jobs are still to come.
3. Rebuild Lantern Bay, its stages and boss.
4. Emberfall, then Frosthollow. **Emberfall is built:** forge village, slalom between two lava channels that open in turn, tunnel through the rock, hairpin, jump over the crater lake, and a bridge down over its own road, with foundry weights swinging across it, twelve stages and Cinder.
5. Mosswater, Redrock Mine, then Skyhook, and balance all seven.
