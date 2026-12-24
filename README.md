# BitDeck

A map and a skill race for BitCraft Online, live from the game's public data.

Open it at https://bitdeck.typester.dev.

Not affiliated with or endorsed by Clockwork Labs.

## Use it

**Map**: the whole world with its roads.

- Give your character's name in the top bar, and the map goes along with them.
- **On the map** puts whole tiers of trees, ore, plants and more on it, any creature or resource by itself, and players
  you follow. What there is too much of shows in a dashed square round the middle.
- **Claims** lists every claim: by name, by tier, or by having a market, a regional bank or a waystone.
- Click a place, then **Sail here**, for the quickest way by sea in the wind there is now, with the turns, the time it
  takes and when you arrive. It is worked out for your own boat and Sailing level, or for those you pick, and kept up as
  you go.
- The star on a place's card keeps the place in your browser, by a name of your own. **Saved places** lists them, and
  copies a link that hands them all on.
- Paste a place copied in the game (right click on the ground, Copy Coordinates Hyperlink) on the map, and it opens
  there.

**Race**: a live skill race between the players you pick, with the XP to the one above, XP an hour and what each is
doing. The address holds the boards, so a link opens the same race.

## How it works

The page reads the game's public tables straight from two community relays, relay.bitcraftsync.app and
relay.bitjita.com, over WebSocket. It has no server of its own; what you pick stays in your browser.

The ground, the roads, the sea and a first list of the places are read from the relays beforehand and published as a
release of this repository. The wind is the game's own, from its published server code; ways by sea are worked out in
your browser by a small Rust program built for WebAssembly.

## Run it

You need Node 26 and Rust with its `wasm32-unknown-unknown` target.

```sh
npm install
npm run files    # the ground, as last published
npm run sail     # the planner of ways by sea
npm run dev
```

`npm test` and `cargo test` in `crates/sail` run the tests. `npm run world` reads the ground anew from the relays: some
1.5 GB and eight minutes, so seldom.

## Credits

Game data through the community relays bitcraftsync and bitjita. The wind follows BitCraft's published server code
([BitCraftPublic](https://github.com/clockworklabs/BitCraftPublic), Apache-2.0), with KdotJPG's OpenSimplex noise.
