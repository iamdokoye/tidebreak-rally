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
- The pages of a room must be on the same version of the game. `PREFIX` in `src/net/room.ts` keeps versions apart: raise it when cars or rules change.

### Set up the relay

`relay/worker.js` is a small Cloudflare Worker that gives each player a pass to Cloudflare's relay for a few hours. The key stays in the Worker. Cloudflare's relay is free up to 1,000 GB a month.

1. Make a Cloudflare account, open **Realtime > TURN Server** in its dashboard and create a TURN key. Keep the key's ID and API token.
2. In `relay/wrangler.toml`, check that `ORIGINS` lists every address the game is served from.
3. In the `relay` folder run `npx wrangler login`, then `npx wrangler deploy`. It prints the Worker's address.
4. Run `npx wrangler secret put TURN_KEY_ID`, then `npx wrangler secret put TURN_KEY_API_TOKEN`, pasting each value when asked.
5. Put `VITE_RELAY_URL=<the Worker's address>` in `.env.local` and build the game again.

To check it, run `npm run dev` and open `http://localhost:5173/?relayonly` in two tabs: that refuses every direct route, so joining a room only works through the relay.

Room modes and difficulty levels live in `src/race/rules.ts`; a new mode is one more entry in `MODES`. Knockout (landing on a car knocks it out, last one left wins) is decided in `src/race/knockout.ts`: `preyOf` predicts who a hop would naturally land on (with no auto lock-on), asked by the overhead warning and the computers. The stomp mechanic is also enabled in championship stages via `Twist.knockout`. Its numbers are the `knockout` group in `src/config.ts`. A ranked mode would need a server that runs the race, so results can be trusted.

## Tuning

Every tuning value is in `src/config.ts`. The size of the tracks is `SIZE` in `src/track/track.ts`: raise it together with the top speed. While developing (`npm run dev`), T opens a panel for changing them live; the public build has no panel. Add `?debug` to the address for the `rally` object in the browser console.

## Cars

A drift (`swing` and `updateDrift` in `src/physics/vehicle.ts`) is one slide for as long as the button is held. The wheel sets how wide it is and to which side, so it passes through straight and into the next bend without ending; it stops when the button is let go, or once the car runs straight with the wheel centred. Its numbers are under `drift` in `src/config.ts`.

The eight cars are in `src/race/roster.ts`, two to a class: Balanced (no weak spot), Drift (loose, so they have to slide round bends, and best at it), Heavy (slow, but grips any ground and shoves hard) and Boost (plain until the tank is lit). A car's perks are multipliers in its `stats` (see `Stats` in `src/physics/vehicle.ts`); the bars in the garage are worked out from them. After changing them, raise the number in `PREFIX` in `src/net/room.ts`, so that players on the old numbers cannot join. Its model and wheels are the entries with the same id in `src/render/cars.ts`, shaped with the tools in `src/render/sculpt.ts`. Every pipe made with `nozzle` gets its own boost flame. Drivers are in `src/render/drivers.ts`.

## Championship

Twelve stages and a boss per track, in `src/championship/stages.ts`. A stage is one entry: its goal, how many laps, how good the computers are, and anything special about the race. `run.ts` counts goals during a race and gives the stars, and `progress.ts` says what is open. Stars are saved in the browser, by position, so do not reorder stages once the game is out. A save carries a version and keeps the one before it as a backup; if its shape ever changes, raise `SAVE_VERSION` and convert older ones in `openSave`. What a stage changes about the race itself is a `Twist` (`src/race/rules.ts`), which rooms and quick races never use.

A boss's trick is a set of three acts in `src/race/boss.ts`, one per third of the race. Every act is announced `TELL` seconds ahead, and every pattern leaves a gap wider than a car.

While developing, open the game with `?unlock` to have every stage open. Nothing is saved then.

## Items and dodging

`targetOf` in `src/race/items.ts` decides who a disc or drone goes for. The item, the brackets on screen and the computers all ask it, so they never disagree. `HOP` there says how high a hop must be to clear each attack; a clean one adds `config.hop.reward` to the tank. Computers score what they carry in `src/race/aiItems.ts`; how carefully they check a shot is `aim` for each level in `src/config.ts`.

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

Each track's grading, air and ground cover are in `src/render/themes.ts`.

## Assets

Every model, texture, sound and note of music is generated by code in this project. No outside assets are used. Libraries: three.js, PeerJS and lil-gui, all MIT licensed.

## OpenGame

`opengame.json` holds the game's details for [OpenGame](https://opengame.io). `opengame check . --build` builds and checks it, `opengame deploy .` uploads a private preview. `src/net/site.ts` uses OpenGame's SDK (`@opengamehq/sdk`, Apache-2.0) for invite links and the page's mute and pause. On any other host it does nothing, and rooms use `#CODE` links.
