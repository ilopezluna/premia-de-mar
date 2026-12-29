# Premià de Mar · 3D Atlas

An interactive, 100% static-frontend 3D city atlas of **Premià de Mar** (Maresme, Catalonia), built with **Three.js**, **WebGL 2**, and open geospatial data. Inspired by [buer.wittek.dev](https://buer.wittek.dev/).

**[Live Demo on GitHub Pages →](https://ilopezluna.github.io/premia-de-mar/)**

## Features

- **Real Official Geodata**: 10,354 exact stepped building parts and real floor heights from the **Spanish Cadastre INSPIRE (DGC)**, 1,517 streets and 449 named roads from **OpenStreetMap**, 2,061 botanical trees, a real **DEM elevation mesh** (0 m coast to 343 m Serralada Litoral hills), and a high-resolution **ICGC** orthophoto.
- **Mediterranean PBR Architecture**: Four procedural PBR facade styles (Maresme townhouses with louvered shutters, Catalan apartment blocks with ground-floor storefronts and balconies, whitewashed coastal blocks, and civic/historic masonry), pitched terracotta clay roofs, flat *terrats* with rooftop penthouses, and contact ambient occlusion.
- **Handcrafted Landmarks**: Custom 3D models for **Església de Sant Cristòfol** (nave, rose window, glowing stained glass, and bell tower), the **Fàbrica del Gas** brick chimney, and **Marina Port Premià** with pontoons and bobbing sailboats.
- **Living 3D Streets**: Asphalt roads with lane markings, raised sidewalks, cobblestone pedestrian paths, streetlamps that illuminate at dusk, parked cars, coastal palm trees, and an animated **Rodalies R1** commuter train.
- **Dynamic Atmosphere**: Volumetric cloudy sky shader with PMREM environment reflections, 6 time-of-day presets (*Morning* to *Blue hour*), continuous solar time-lapse, animated Mediterranean sea, and an **After rain** mode with wet reflective streets.
- **Navigation & Multilingual HUD**: **Explore**, **Walk** (street-level first-person snapped to roads), **Flyover** (guided aerial tour), and **Places** modes; live street & landmark search; circular minimap and interactive 2D map; shareable view URLs (`#v/...`); photo export; and **Català / Español / English** UI.

## Controls

| Input | Action |
| :--- | :--- |
| Drag / Right-drag / Scroll | Orbit, pan, and zoom (Explore) or look around (Walk) |
| `WASD` / Arrow keys | Move (`Shift` boost, `E` / `Q` altitude) |
| Double-click ground | Fly to clicked location |
| `M` | Toggle 2D town map |
| `H` | Return to Església de Sant Cristòfol |
| `L` | Play / pause solar daylight cycle |
| `P` | Save PNG screenshot |
| `F` | Toggle fullscreen |
| `?` | Open controls & open data credits |

## Local Development

```bash
npm install
npm run dev
```

### Scripts

- `npm run dev` — Start the Vite development server
- `npm test` — Run behavioral tests with Vitest
- `npm run build` — Type-check and build the static production bundle into `dist/`
- `npm run fetch-data` — Re-download and rebuild `public/world/premia.json` and `public/world/ortho.jpg` from OpenStreetMap, ICGC WMS, and Terrarium DEM tiles
- `npm run fetch-textures` — Re-download Poly Haven CC0 PBR textures and Wikimedia Commons landmark photos into `public/textures/`

## Open Data & Credits

- **Buildings & Exact Floor Heights**: [Dirección General del Catastro — INSPIRE Buildings (BU)](https://www.catastro.hacienda.gob.es/webinspire/) (`08171 - Premià de Mar`)
- **Streets, Roads & Surrounding Context**: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (`ODbL 1.0`, via Overpass API)
- **Aerial Orthophoto**: [Institut Cartogràfic i Geològic de Catalunya (ICGC)](https://www.icgc.cat/) (`CC BY 4.0`)
- **Elevation (DEM)**: [Mapzen / AWS Open Data Terrarium Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
- **PBR Surface Textures**: [Poly Haven](https://polyhaven.com/) (`CC0` — brick, plaster, terracotta tiles, asphalt, cobblestone, sand)
- **Landmark Photography**: [Wikimedia Commons](https://commons.wikimedia.org/) contributors (`CC BY-SA 4.0` / `CC BY 2.0`, full per-file attribution in `public/textures/credits.json`)
- **3D Engine & UI**: [Three.js](https://threejs.org/), [Vite](https://vite.dev/), [Lucide Icons](https://lucide.dev/), [Inter](https://rsms.me/inter/)

## License

Code is released under the [MIT License](LICENSE). Geospatial data remains subject to each source's respective open license listed above.
