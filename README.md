# Agent Starship

See AI agents at work as a toy crew on a 3D starship, right in your browser.

**[See it live](https://77rentals.github.io/agent-starship/)**

![The ship from above: crew at their consoles, a station asking for help and a "Mission complete" note](docs/ship.png)

This demo is simulated. The private version shows my real Claude Code agents and a few background jobs. A hook reports when each agent starts, waits or finishes, and the ship polls a feed to show it.

## What you can do

- Watch the crew. A station at work has its figure at a console with a bubble: what it is doing, or three dots when there is no room for the words (zoom in to read them). "Needs you" means it is waiting for the captain.
- Click or tap a station to see when it last started and finished, and follow its crew member around.
- Jump from room to room, drag to turn the view, or switch on film mode for a slow orbit with the panels hidden.
- Turn on the ship sound (it starts off).

## What is interesting inside

- **Drawn in code.** The ship, the crew and the textures are built with three.js and canvas drawing. The repo has no model, image or sound files for the app (`docs/ship.png` is only the picture above), and the sounds are synthesized.
- **Light when idle.** While no work is moving anyone and the camera is still, it draws about 30 frames a second instead of one per screen refresh, and it stops drawing when the tab is hidden or the ship is scrolled out of view. The aim is a page you can leave open all day. The demo is rarely idle, though, because someone is nearly always moving.
- **Flat fallback.** Without WebGL, or with "reduce motion" turned on, you get a flat deck with the same stations.
- **No server.** The demo is worked out from the clock in [`src/bridge/demo.ts`](src/bridge/demo.ts). There is nothing to sign in to.

Built with React, TypeScript, react-three-fiber and Vite.

## Run it

You need [Node.js](https://nodejs.org/) (version 24 is what the build workflow uses).

```sh
npm ci          # install
npm run dev     # open the address it prints
npm test        # run the tests
npm run build   # type check and build into dist/
```

## License

[MIT](LICENSE)

This is a clean copy of a private project, so its history starts here.

Made by [Sebastian Ruiz](https://sebastianruiz.online).
