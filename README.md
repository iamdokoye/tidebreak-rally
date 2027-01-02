# Tidebreak Rally

An original 3D beach buggy racer for desktop and phone browsers. Three laps of Coral Run (a sandy coast), Lantern Bay (a city at dusk), Emberfall (a volcano) or Frosthollow (a frozen mountain pass) against seven computer drivers, or online with up to seven friends.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run phone    # HTTPS on your network, for a phone on the same Wi-Fi (tilt steering needs HTTPS)
npm test
npm run build    # the finished game, in dist/
```

## Put it online

The build is plain files, so any static host with HTTPS works. There is no server of ours to run and nothing to configure.

**Netlify, by drag and drop**

1. Run `npm run build`.
2. Sign in at https://app.netlify.com/drop and drop the `dist` folder on the page.
3. Open the address it gives you. To update, drop a new `dist` on the site's Deploys page.

**Cloudflare Pages, from the terminal**

1. Run `npm run build`.
2. Run `npx wrangler login`, then `npx wrangler pages deploy dist --project-name tidebreak-rally`.

**GitHub Pages, Vercel or anything else**: build command `npm run build`, output folder `dist`. Paths are relative, so a sub-folder address works too.

After deploying: open the address on two devices on different networks, create a room on one and open its link on the other.

## How online play works

Rooms hold up to eight people (`SEATS` in `src/net/protocol.ts`). The host's browser runs the race and every guest's browser connects to it directly over WebRTC. The free public PeerJS server only introduces them. It has no uptime guarantee.

- Your own car answers at once and is corrected if the host disagrees. Everyone else is carried forward to the present from their last report (`GuestGame` in `src/net/games.ts`), so a normal connection's delay is not seen.
- With eight players the host sends about 155 KB a second.
- **Relay.** Some mobile and office networks block direct connections. Those players can only join through a relay, set up below. Without one the game still works for everyone else.
- The pages of a room must be on the same version of the game. `PREFIX` in `src/net/room.ts` keeps versions apart: raise it when cars, tracks or rules change. When a track's road moves, also raise its number in `src/track/routes.ts`, so old ghosts and best times are not raced against.

### Set up the relay

`relay/worker.js` is a small Cloudflare Worker that gives each player a pass to Cloudflare's relay for a few hours. The key stays in the Worker. Cloudflare's relay is free up to 1,000 GB a month.

1. Make a Cloudflare account, open **Realtime > TURN Server** in its dashboard and create a TURN key. Keep the key's ID and API token.
2. In `relay/wrangler.toml`, check that `ORIGINS` lists every address the game is served from.
3. In the `relay` folder run `npx wrangler login`, then `npx wrangler deploy`. It prints the Worker's address.
4. Run `npx wrangler secret put TURN_KEY_ID`, then `npx wrangler secret put TURN_KEY_API_TOKEN`, pasting each value when asked.
5. Put `VITE_RELAY_URL=<the Worker's address>` in `.env.local` and build the game again.

To check it, run `npm run dev` and open `http://localhost:5173/?relayonly` in two tabs: that refuses every direct route, so joining a room only works through the relay.

On Hard, computer drivers take shortcuts (`cuts` in `config.aiHard` is how often). `src/race/aiRoutes.ts` works out the line through each one. They keep out of flooded ones, and longer ways round. The minimap shows shortcuts on Easy only (and with no computer drivers), never in the championship. Nothing on the track points them out: they are for players to find.

Room modes and difficulty levels live in `src/race/rules.ts`; a new mode is one more entry in `MODES`. Hopping onto a car flattens it and puts it out for three seconds, in every race but a time trial (friends in co-op are safe from each other). `src/race/knockout.ts` decides it: `preyOf` predicts who a hop would naturally land on (with no auto lock-on), asked by the overhead warning and the computers. Computers jump on others too, except in championship stages (`Twist.truce`). Its numbers are the `knockout` group in `src/config.ts`. A ranked mode would need a server that runs the race, so results can be trusted.

## Tuning

Every tuning value is in `src/config.ts`. The size of the tracks is `SIZE` in `src/track/track.ts`: raise it together with the top speed. While developing (`npm run dev`), T opens a panel for changing them live; the public build has no panel. Add `?debug` to the address for the `rally` object in the browser console.

## Cars

A drift (`swing` and `updateDrift` in `src/physics/vehicle.ts`) is one slide for as long as the button is held. Centred, the wheel holds a steady angle and line. Steering into the slide tightens it, steering out of it widens it, and hard over carries it to the other side without ending. It stops when the button is let go, or once the car has been steered straight and the wheel is centred. Without a drift, the nose turns no faster than the tyres can bend the path (`steering.pastLimit`), so going in too fast runs wide. Its numbers are under `drift` in `src/config.ts`.

The eight cars are in `src/race/roster.ts`, two to a class: Balanced (no weak spot), Drift (loose, so they have to slide round bends, which fills their tank fast), Heavy (fastest on a straight and hard to shove, but slow to get going and wide in a turn) and Boost (slow until the tank is lit). A car's perks are multipliers in its `stats` (see `Stats` in `src/physics/vehicle.ts`); the bars in the garage, 1 to 10, are worked out from them. Every car's six bars add up to 33, so none is simply better than another, and laps on the same driver stay within a few percent. After changing them, raise the number in `PREFIX` in `src/net/room.ts`, so that players on the old numbers cannot join. Players can tune a car for quick races: `src/race/loadout.ts` says how far a stat may move, what a step costs, and where a car has its own ceiling. A stat below the All-Rounder's has a price on the road as well, under `weak` in `src/config.ts`: slow to reach top speed, late and wide in bends, wobbly slides, or thrown about and slowed in a crash. Those are what keep people from putting everything into speed, so after changing them or a price, race extreme builds against each other again. Rooms and the championship use cars as they come. A car's model and wheels are the entries with the same id in `src/render/cars.ts`, shaped with the tools in `src/render/sculpt.ts`. Every pipe made with `nozzle` gets its own boost flame. Drivers are in `src/render/drivers.ts`.

## Championship

Twelve stages and a boss per track, in `src/championship/stages.ts`. A stage is one entry: its goal, how many laps, how good the computers are, and anything special about the race. `run.ts` counts goals during a race and gives the stars, and `progress.ts` says what is open. Stars are saved in the browser, by position, so do not reorder stages once the game is out. A save carries a version and keeps the one before it as a backup; if its shape ever changes, raise `SAVE_VERSION` and convert older ones in `openSave`. What a stage changes about the race itself is a `Twist` (`src/race/rules.ts`), which rooms and quick races never use.

A boss's trick is a set of three acts in `src/race/boss.ts`, one per third of the race. Every act is announced `TELL` seconds ahead, and every pattern leaves a gap wider than a car.

While developing, open the game with `?unlock` to have every stage open. Nothing is saved then.

## Items and dodging

`targetOf` in `src/race/items.ts` decides who a disc or drone goes for. The item, the brackets on screen and the computers all ask it, so they never disagree. `HOP` there says how high a hop must be to clear each attack; a clean one adds `config.hop.reward` to the tank. Computers score what they carry in `src/race/aiItems.ts`; how carefully they check a shot is `aim` for each level in `src/config.ts`.

A car in a Tide surge also drives through things that stop everyone else: big trees, rocks, crystals, stone columns, huts and street lamps. Maps add those with `track.tough`, and their kinds are in `src/track/breakables.ts`. They stay down for the rest of the race. Buildings and walls never give way.

## Maps

Maps are listed in `src/track/maps.ts`. A new one needs a layout (see `src/track/lanternBay.ts`: road, sections, shortcuts, buildings, pickups) and a theme in `src/render/themes.ts` (sun, sky, fog, water, ground and rock colours, dust). A layout can also have `tides` that cover and uncover shortcuts, and with `lava: true` those tides, its `lakes` and its `streams` are molten: see `src/track/emberfall.ts`, and `src/render/volcano.ts` for how it is drawn.

## Graphics

Quality levels are in `src/render/quality.ts`. On Auto the game times the device behind the loading screen and picks one; during a race only the resolution moves.

| | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Normal, roughness and occlusion maps (`pbr.ts`), made from the procedural textures | | yes | yes | yes |
| Grass and stones placed by the graphics chip (`cover.ts`) | | 1,800 | 5,000 | 9,000 |
| Reflections in the sea and in puddles (`mirror.ts`) | | | yes | sharper |
| Shafts of sunlight, bloom and colour grading (`glow.ts`) | | | yes | finer |
| Lens effects: soft focus in the menus and after the finish, ripples from blasts, colour fringes under boost (`cinema.ts`) | | | yes | yes |
| Debris and barrels that pile up, float and get shoved by cars (`src/effects/loose.ts`) | | yes | yes | yes |

Each track's grading, air and ground cover are in `src/render/themes.ts`.

The sea is four travelling waves in `src/render/waves.ts`, written once for the graphics chip and once for the game, so spray and floating barrels follow the water that is drawn. `swell` in a theme's `water` says how high they are. They die away in the shallows, where cars drive.

Rapier moves loose things only, never a car. Online play replays each race exactly on every machine, and the cars' own physics (`src/physics/vehicle.ts`) is built for that. Rapier and the lens effects are downloaded after the game has started or only on the levels that use them.

## Best times

The ten best times for each track are kept in the browser, with races and time trials apart (`src/race/times.ts`). They show in Race setup, and after a time trial. They are not shared between players.

## Assets

Every model, texture, sound and note of music is generated by code in this project. No outside assets are used.

| Library | For | Licence |
|---|---|---|
| three.js, PeerJS, lil-gui | Drawing, online rooms, the tuning panel | MIT |
| ZzFX | The gritty sounds: blasts, crunches, splashes | MIT |
| Postprocessing | Lens effects | Zlib |
| Rapier (`@dimforge/rapier3d-compat`) | Loose debris | Apache-2.0 |
| OpenGame SDK | Invite links on OpenGame | Apache-2.0 |

All of them allow commercial use. Keep their licence notices with the game when you release it.

Postprocessing 6.39.6 does not list three.js 0.188 as supported yet, so `overrides` in `package.json` lets it install. Remove that once a newer version does, and look at the menus and a blast on High after updating either one.

## OpenGame

`opengame.json` holds the game's details for [OpenGame](https://opengame.io). `opengame check . --build` builds and checks it, `opengame deploy .` uploads a private preview. `src/net/site.ts` uses OpenGame's SDK (`@opengamehq/sdk`, Apache-2.0) for invite links and the page's mute and pause. On any other host it does nothing, and rooms use `#CODE` links.

On OpenGame, championship stars, car tuning and best times also go to the player's cloud save (`src/net/cloud.ts`, `src/ui/save.ts`), so they follow a signed-in player to other devices. Two devices are joined: the most stars, every best time and the latest tuning win. Anywhere else they stay in the browser. Ghosts, settings and the player's name are always per device. Raise `SAVE_FORMAT` when a track or car is added or a save changes shape.
