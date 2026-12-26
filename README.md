# Basel

Basel's old town in 3D, building by building, as it is now: at Basel's current time, date and season, with people, trams and the Rhine.
The idea comes from [View of Delft](https://delft.meuleman.org/) (Wouter Meuleman), but the code, the look and the
mechanics are our own. It is not a copy of his interface.

**Live:** https://cantography.ch/basel/ (built and deployed by rafapolo/cantography's workflow; also at https://rafapolo.github.io/basel/).

## Sources (surveyed on 2026-11-05)

| Role | Source | Notes |
|---|---|---|
| 3D buildings | swissBUILDINGS3D 3.0 (swisstopo, OGD) | STAC `data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissbuildings3d_3_0`, `.gdb.zip` / `.dwg.zip` tiles in EPSG:2056 with LN02 heights (5728). Basel falls in `1047-32/34/41/43`, `1067-12`… |
| Year of construction | GWR (BFS) | `api3.geo.admin.ch/.../identify` on the `ch.bfs.gebaeude_wohnungs_register` layer: `gbauj` (year), `gbaup` (period code), `gastw` (floors), `ganzwhg` (flats). E.g. Münsterplatz 9 = 1100, Rittergasse 7 = 1871 |
| Statistics | data.bs.ch (Opendatasoft v2.1) | GWR buildings `100230`, dwellings `100232`, entrances `100231`, population by district `100126`, district boundaries `100042`, 2026–2050 scenarios `100007`, district indicators `100226` |
| Aerial photo | swissIMAGE 10 cm, 2024 edition (swisstopo, OGD) | STAC `ch.swisstopo.swissimage-dop10`, resampled to ~27 cm/px on the ground and the roofs |
| Streets, Rhine, trams | OpenStreetMap | © OpenStreetMap contributors (ODbL) |
| Reference photos | Panoramax and Wikimedia Commons | only in `design/comparacao/`, with each photo's author and license in `refs.json` |

## What is there

- **The Altstadt in 3D** (`docs/`): 1,739 buildings (1,892 swissBUILDINGS3D solids), 94.1% with the exact GWR year,
  terrain, the Rhine, streets and trams. Click a building to see its address, year, floors, flats and use.
- **Now, not then:** the city opens at the current time and date in Basel and follows the clock (the panel shows the time
  and the season); the season drives the trees, clothes, light and who is out. Night with lit windows. The old time machine
  (1100–2026, pale lots, demolished-building pins, colour by era) was removed on 2026-11-19 to focus on the present.
- **Procedural façades** (`docs/fachadas.js`): floors from the GWR, windows, doors and shop fronts, render, red
  sandstone or concrete and glass by age and use, plinths, tiled roofs, chimneys and dormers — all in the shader.
- **Aerial photo** on the ground and the roofs (`docs/ortofoto.js`): opens with a 68 KB overview and streams the 16
  tiles in the background, nearest to the camera first.
- **Two-minute tour** with music generated in the browser (fife, Basel drum and bells): a flight past the Münster and the
  Pfalz, the Rheinsprung, the Mittlere Brücke, the Rheinbord and Clarastrasse, down the Rhine, the Marktplatz and the
  Barfüsserplatz, while the date runs from January to December: button at the top or `?tour=1` (`?tour=de`). Script, captions and sound in [design/tour.md](design/tour.md) (Portuguese).
- **Fixed cameras** to compare with the real city: `?cam=pfalz|munster|reno|rathaus|marktplatz|rheinsprung`.
  The side-by-side comparison with openly licensed photos is in [design/comparacao/](design/comparacao/).
- **The Rhine** (`docs/agua.js`, data from `script/reno.py` -> `docs/data/reno.json`): OSM river polygon (way 1467859273, ODbL) instead of a height threshold, planar reflection of the buildings plus Preetham sky colours (off in light mode), waves travelling north-west (downstream), foam along the banks and around the bridge piers, water colour from the live data.bs.ch temperature (100046, CC BY 4.0) and turbidity (100323, CC0) with an offline snapshot, sandstone quay walls, bridge piers and bank stairs as geometry.
- **Light and sky** (`docs/ceu.js`): the real sun for Basel (47.557 N, 7.59 E; SunCalc formulas, EU daylight saving) with time and date
  controls in the panel (`?hora=15.5&data=2026-06-21`; by default it opens at the current time and date in Basel, Europe/Zurich, and follows the clock until you move the controls); physical sky (Preetham) with the fog taken from the same
  sky, AgX tone mapping (the same curve in both modes, `docs/luz-ceu.js`) with slow auto-exposure, cascaded shadow maps (3 cascades), ambient occlusion (GTAO, half resolution) and bloom
  at night only. The "night" switch slides to 22:30 and back. **Light mode** (`?leve=1`, automatic on phones): no CSM, GTAO or bloom.
- **Trees and green** (`docs/arvores.js`, data from `script/arvores.py`): 1,195 trees of the Basel tree register (data.bs.ch 100052, CC BY 4.0) plus 193 OSM-only trees, instanced per genus class with 4 LODs (leaf-card crowns that let the sun through; the farthest LOD casts no shadow), wind sway, autumn colours and leaf fall driven by `ceu.estado().data`, bare branches in winter; OSM lawns and gardens draped on the terrain. Height comes from age and genus (the register has no height); crowns are calibrated against the 2024 canopy cover (100357). `?arvores=0` turns it off.
- **Street details** (`docs/detalhes.js`, positions in `docs/data/detalhes.json` from `script/detalhes.py`): fountains with water and jets,
  street lamps that light up at night (glow in the bloom plus a light pool on the ground), benches, bins, bike racks, café awnings,
  tables with or without parasols and bistro tables, placed from OSM `outdoor_seating` (parasols 20 April to 10 October, from the date of `ceu.estado()`), generic shop signs, Basel flags on public buildings,
  the Rhine cable ferries and ships. All instanced; `?detalhes=0` turns it off.
  Sources: OpenStreetMap (ODbL), data.bs.ch 100008 (fountains, IWB, free use with attribution) and 100241 (bike racks, CC BY 4.0).
- **Walls, fences and hedges** (`docs/barreiras.js`, `docs/data/barreiras.json` from `script/barreiras.py`): OSM `barrier=wall|retaining_wall|fence|hedge` ways (ODbL) as stretched instanced boxes on the terrain: plaster/sandstone walls with a cap, retaining walls following the slope, iron/wood/wire fences (alpha-tested pattern) and seasonal hedges; skips buildings, streets, the old city wall and the Rhine quays. `?barreiras=0` hides them.
- **Doors** (`docs/portas.js`, `docs/data/portas.json` from `script/portas.py`): one instanced door per OSM `entrance=*` node, snapped to the nearest wall (7,2 k): wood/metal leaf, sandstone frame on pre-1919 buildings, step, shop glass, wide gates for garage/service, a lamp above main doors at night. `?portas=0` turns it off.
- **People and motion** (`docs/vida.js`, `docs/ambiente-som.js`, data by `script/vida.py` → `docs/data/vida.json`): BVB (green) and BLT (yellow) trams run on the OSM rails by the Swiss static GTFS timetable (opentransportdata.swiss; weekday/Saturday/Sunday reference days), instanced pedestrians (leg and arm swing in the shader) on streets and squares, denser near the data.bs.ch 100013 counters and following their hourly/weekly/monthly profile, bicycles, a few cars outside the pedestrian zone, gulls over the Rhine, and Wickelfisch swimmers in summer (zones 100270). Density follows `ceu.estado()` and the time-machine year (no trams before 1895, bikes 1890, cars 1910). Ambient sound (water, crowd, trams, hourly church bells, gulls; Web Audio, no files) has its own switch; `?vida=0` hides everything. Respects `ceu.leve` and `prefers-reduced-motion`.
- **Closer to the street** (2026-12-15, techniques learned from [hsl-3d](https://jussisaurio.github.io/hsl-3d/), our own code): street lamps
  light the ground, walls, people and cars with direction and a glint on smooth asphalt (`docs/luz-postes.js`: the 48
  lamps nearest the camera as uniforms, fading from 59 to 96 m; the ground's road-class glow stays for the far city);
  the four nearest trams and cars throw headlight cones and short red tail light on the street at night; walkers bend
  the knee with two-bone IK so the planted foot does not slide, and every walker and cyclist gets a cheap ground decal
  (contact shadow plus a sun shadow stretched away from the sun, no shadow map); cars are a rounded lofted body with a
  sloped windscreen; windows have the glass recessed 14 cm behind the reveal and a traced room behind it (back wall,
  sides, ceiling, floor, a shelf or a picture), with the sky reflection growing at grazing angles.
- **E-bike and rider** (2026-12-26, `docs/ciclista.js`): one lofted model for both cameras (V switches): two-bone arms and legs,
  gloved hands closed on the grips with two fingers on the brake levers, handlebar and front wheel that steer into the turn, level
  pedals and a display with the real speed. In first person the bike's depth is squeezed in front of the city with its own 10 cm
  clip, so `camera.near` (1 m) stays as it is.
- **Façades up close** (2026-12-25, `docs/fachadas.js`): sills, frames, lintels, cornices and string courses cast an analytic sun
  shadow (direct light only, no geometry), with a style per period: quoins, pale frames and French windows for 1870-1949,
  a few half-timbered medieval houses, coloured parapets for 1950-89. Shops have a traced interior, doors have arches and
  panels, plaster is patched and stained. Decoration is invented per building, not surveyed; façades read from photos
  get none. Wall pieces that arrive slightly tilted are merged, so no more blind triangles.
- **One sky for everything** (2026-12-25, `docs/luz-ceu.js`): a spherical-harmonics light probe built from the current sky and ground
  replaces the hemisphere light, and window glass, fountain water, cars and trams reflect the same analytic sky (`ceuRefl`, no extra
  texture, so it also runs in light mode). Fine patterns (tiles, paving, waves) fade by pixel size instead of shimmering.
  The Rhine mirror draws only what shows in the water, every other frame while the camera moves and one in six when it is
  still. `?expo=` overrides the exposure for comparisons.
- **The look of a miniature** (2026-12-09, after [Living Utrecht](https://living.aprxi.com/)): AgX tone mapping with a final
  colour and sharpening pass (CAS) that also scales the internal resolution up to the screen's (`ceu.js`), stronger ambient
  occlusion, a layered haze that integrates an exponential height layer (`bruma.js`: the far city fades from the street,
  the ground stays clear from above), floor bands on distant façades, roof colour from the aerial photo, a darker mirror-like
  Rhine with light columns at night, street light by OSM road class at night (`chao.js`), place labels with zoom ranges and
  de-collision (`rotulos.js`, districts from data.bs.ch 100042 via `script/rotulos.py`), a slimmer interface with the panel
  collapsed, a line-drawn skyline on the loading screen, a ~90° camera turn on opening, and a zoom out to 12 km, above the
  low and middle cloud layers (`nuvens.js`). Debug: `?bruma=0`, `?dbg=semfinal`, `?rotulos=0`.
- **Two languages:** English (default) and German, from the selector at the top or `?lang=de`.

### Time and sun API (for the Rhine, trees, etc.)

```js
import { ceu } from './ceu.js';            // or window.ceu
ceu.estado()   // { data, hora, altitude (rad), altitudeGraus, azimute (rad, from north, clockwise), dir: Vector3 (ground to sun; x east, y up, z -north),
               //   noite (0..1), dia (0..1), luz:{cor, intensidade}, nascer, poente (local hour) }
ceu.definirHora(h, { animar })   // local hour 0-24; animar = slides over 3 s
ceu.definirData('2026-06-21')
ceu.noite(true|false)
ceu.aoMudar((estado) => {...})   // returns an unsubscribe fn; also fires the 'ceu:mudou' event on window
ceu.solEm('2026-12-21', 12)      // pure state, does not touch the scene
ceu.leve                         // is light mode on?
```

## How to reproduce

```sh
script/baixa.sh                                                                    # raw sources → data/raw/
uv run --with polars --with shapely --with pyproj --with numpy script/predios.py   # → docs/data/
uv run --with rasterio --with numpy --with pillow script/ortofoto.py               # → docs/data/ortofoto/
python3 -m http.server -d docs 8000                                                # http://localhost:8000
uv run --with playwright script/capturas.py http://localhost:8000 design/comparacao/YYYY-MM-DD  # 6 captures + fps and weight
```

`data/` (the raw sources, ~500 MB) goes neither to git nor to the site; `docs/data/` is generated and versioned.

## Data licenses

Buildings, terrain and aerial photo: © swisstopo, open government data (OGD). Building year and use: GWR (BFS) and
data.bs.ch. Streets and river: © OpenStreetMap contributors, ODbL.

## Tasks

See [tasks/README.md](tasks/README.md) (in Portuguese).
