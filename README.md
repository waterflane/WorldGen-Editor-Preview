<div align="center">

<img src="worldgen_editor_icon.png" alt="WorldGen Editor Preview Logo" width="84" height="84">

# WorldGen Editor Preview

**Visual map editor and exact Java biome/height previewer for [WorldGen Editor](https://github.com/waterflane/WorldGen-Editor) (`0.4.0`).**

[![Protocol](https://img.shields.io/badge/Preview%20Protocol-4-blue?style=flat-square)](#start-the-java-preview)
[![Targets](https://img.shields.io/badge/Targets-1.21.1%20NeoForge%20%7C%201.20.1%20Forge-orange?style=flat-square)](#start-the-java-preview)
[![License](https://img.shields.io/badge/License-MIT-lightgrey?style=flat-square)](LICENSE.txt)

</div>

---

<p align="center">
  <img src="docs/images/preview-hero-biomes.png" alt="WorldGen Editor Preview showing Lagoon biomes, relief shading, and Y height HUD" width="49%">
  <img src="docs/images/preview-painting-layers.png" alt="Painting separate land and ocean layers on Map canvas" width="49%">
</p>

## Key Capabilities (`0.4.0`)

- **Multi-Version Java Backend (`Protocol 4`)** — Switch seamlessly between **`1.21.1 · NeoForge`** and **`1.20.1 · Forge`** inside **Map settings**.
- **Separate Land & Ocean Brush Layers** — Paint land (`B`) into **`Painted land`** (`painted_map`) and ocean (`E`) into **`Painted ocean`** (`painted_ocean`). Ocean brushes render with an opaque teal fill and cyan edge over any underlying island without producing open-water halos.
- **Assembled Contour Objects** — Select any painted island or ocean component (`V`) and convert it into a movable, scalable, rotatable **`outlined_island`** or **`outlined_ocean`** object (`generation_version: 5`).
- **Custom Coast & Ocean Behavior** — Configure block-accurate **`Beach width`** and **`Shallow ocean width`** on islands, plus **`Carve land`** and ocean climate (`Default`, `Natural`, `Temperate`, `Cold`, `Warm`) on ocean objects.
- **Inline Project Renaming** — Click the project title in the top bar to rename your map directly (`Enter` saves, `Esc` cancels), synced with `Map name`, browser tab title, and `.wge.json` / `.json` export filenames.
- **Real Biomes, Relief & Height (`Y`) Readout** — Press `I` (or click **Update biomes**) to inspect exact Java biomes, optional **Base relief shading**, fixed height slices (`Y = 300 / 64 / 0 / -32`), and live terrain height **`Y`** in both the bottom-left HUD (`x …, y …, z …`) and the hover biome tooltip.
- **Modpack & `mods` Folder Import (`1.21.1 NeoForge`)** — Click **Import modpack / mods folder** to choose a Minecraft instance folder, its `mods/` directory, or a folder of `.jar` files via the system folder picker. Client-only UI/rendering mods are filtered automatically in an isolated snapshot.

<p align="center">
  <img src="docs/images/preview-assembled-objects.png" alt="Assembled outlined_island and outlined_ocean objects in inspector" width="85%">
</p>

## Map Modes & Controls

- **`Map canvas` (Offline Mask)**: Fast deterministic 64-bit mask preview (`index.html` works standalone for quick sketching).
- **`Biomes (Java)`**: Connects to the local protocol-4 Java preview launcher (`http://127.0.0.1:8765/`) to sample exact Minecraft + WGE (or modded) biomes and base surface heights.
- **Shortcuts**: `V` Select/Move · `B` Paint land · `E` Paint ocean · `H` / `Space` Pan · `I` Update & inspect biomes · `Home` Frame all · `Ctrl+Z` / `Ctrl+Shift+Z` Undo/Redo · `Ctrl+D` Duplicate · `Delete` Remove.
- **Save & Export**:
  - **Save project** downloads a `.wge.json` project (with seed, camera view, target, and profile metadata).
  - **Export Minecraft preset** downloads a standalone `.json` preset.
  - Both `.wge.json` and `.json` files can be placed directly into `config/worldgen_editor/presets/` in Minecraft.
  - Local edits are auto-saved in browser IndexedDB (**Restore local draft**).

## Portable Windows App (`.exe`)

Download **`WorldGen-Editor-Preview-0.4.0-windows-x64-portable.zip`** from Releases, extract it anywhere, and launch **`WorldGen Editor Preview.exe`**.

- No Java, Node.js, or Gradle installation is required — Java 21 is bundled inside the app.
- **`Map canvas`** and project editing work completely offline right away.
- On the first switch to **`Biomes (Java)`** for **Minecraft 1.21.1** or **1.20.1**, the launcher downloads the official server jar and mappings directly from Mojang, verifies checksums, caches them locally in `cache/`, and starts the preview server automatically. Subsequent launches work offline.
- A compact controller window and system tray icon let you reopen the browser tab, hide to the tray, or stop the server cleanly.

### Build the Portable `.exe` Yourself

From this repository (with the mod checkouts beside it, plus JDK 21 and JDK 17 installed):

```powershell
.\build-portable.ps1
```

Or double-click `build-portable.cmd`. Output is written to `dist/WorldGen Editor Preview/` and `dist/WorldGen-Editor-Preview-0.4.0-windows-x64-portable.zip`.

## Start the Java Preview (Developer Mode)

Keep this repository beside the mod checkout (`WorldGen Editor` / `WorldGen Editor NeoForge`), with **Java 21+** installed (and **Java 17+** if preparing the `1.20.1 Forge` target as well):

```powershell
.\start-preview.ps1 -Prepare
```

After the first preparation, subsequent runs only need:

```powershell
.\start-preview.ps1
```

Open `http://127.0.0.1:8765/` in your browser. The preview binds strictly to loopback (`127.0.0.1`).

## Tests

Requires **Node.js 20+**:

```powershell
node --test tests/*.test.cjs
node tests/benchmark.cjs
node tests/editor-benchmark.cjs
```

## License

MIT — see [LICENSE.txt](LICENSE.txt).
