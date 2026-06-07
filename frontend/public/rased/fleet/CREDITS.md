# Rased Fleet Sprites

Pre-rendered 3D vehicle sprites used by the Rased map traffic simulation layer.

## Source

**Chequered Ink — 3D Cars Graphics Pack**

- Site: https://chequered.ink/3d-cars-graphics-pack/
- Download: https://ci.itch.io/3d-cars-graphics-pack

Free for use in commercial and non-commercial projects. Attribution to
Chequered Ink is appreciated. The raw asset pack is **not** redistributed in
this repository — only the specific frames the Rased product renders are
included, normalized for our map markers.

## What we use

| Rased kind | Source vehicle        | Notes                          |
|------------|-----------------------|--------------------------------|
| `car`      | `car_small_white`     | Clean sedan/SUV silhouette     |
| `truck`    | `pickup_truck_white`  | Cargo / freight stand-in       |
| `van`      | `van_white`           | Service / delivery van         |

White bodies were chosen so the markers read cleanly on both the dark and
light CARTO basemaps. Congestion is conveyed by glow/underlight/lane color
only — never by recoloring the vehicle body.

## Direction naming

Each vehicle has 16 directional frames, named by the **compass heading the
vehicle front points toward** (0 = North/up on the map, clockwise):

```
000 022 045 067 090 112 135 157 180 202 225 247 270 292 315 337
```

These map to the original AssetForge frame order as:

```
frame 12 -> 000 (N)   frame 00 -> 090 (E)
frame 04 -> 180 (S)   frame 08 -> 270 (W)
```
( screen_heading(frame) = (90 + 22.5 * frame) mod 360 )

`rasedVehicleDesign.ts` picks the nearest available frame for a given
`rotationDeg`. CSS rotation is only used as a fallback when a frame is missing.
