# MOTO50

[**Open the 3D showroom →**](https://smartworker08.github.io/Moto50/)

An independent collection of motorcycle studies by [SmartWorker08](https://github.com/SmartWorker08). The first three machines explore how a racing fairing, a motocross frame and a low cruiser change the silhouette of a motorcycle. The long-term goal is a collection of up to 50.

[![Ducati Panigale V4 S in the studio, viewed from the front right](ducati.webp)](https://smartworker08.github.io/Moto50/)

## In the garage

| Study | Motorcycle | Triangles | Web model |
| --- | --- | ---: | ---: |
| 01 · Supersport | Ducati Panigale V4 S | 3,364,000 | [22.2 MB](ducati.glb) |
| 02 · Motocross | Yamaha YZ450F | 892,404 | [9.1 MB](yamaha.glb) |
| 03 · Cruiser | Harley-Davidson Street Bob 117 | 1,428,514 | [7.6 MB](harley.glb) |

![Yamaha YZ450F](yamaha.webp) | ![Harley-Davidson Street Bob 117](harley.webp)
:---: | :---:
Yamaha YZ450F | Harley-Davidson Street Bob 117

Choose a motorcycle, then open its 3D view to rotate and zoom. The studio renders load first so visitors can browse without downloading all three models. Real-time shading and the studio renders may differ. These studies are in development and are unsuitable as technical specifications.

## Run locally

Download the repository or clone it, then serve the files from the repository root with Python 3.

```sh
git clone https://github.com/SmartWorker08/Moto50.git
cd Moto50
python -m http.server 8000 --bind 127.0.0.1
```

Open [localhost:8000](http://127.0.0.1:8000/). Use a modern browser with WebGL 2 for the interactive viewer. No build step, API key or account is required.

## Asset pipeline

The browser files are derivatives of the Moto50 studio models. The web export merges draw calls by material, quantizes positions and encodes mesh buffers with Meshopt. WebP textures are embedded in the binary glTF files. The original triangle counts are retained. The posters are separate studio renders. Each model uses metres, Y up, with the front wheel towards positive X.

## Feedback

For rendering issues, [open an issue](https://github.com/SmartWorker08/Moto50/issues) with the motorcycle name, browser, device and steps to reproduce. Include a screenshot if possible and remove any private details.

## Credits and licensing

- Original website code © 2026 SmartWorker08, [MIT](LICENSE).
- Original motorcycle models, embedded artwork and studio renders © 2026 SmartWorker08, [CC BY 4.0](ASSETS.md).
- Third-party software retains its [own notices](THIRD-PARTY.md).

MOTO50 is an independent project. Manufacturer and model names identify the motorcycles depicted. No manufacturer affiliation or endorsement is implied.
