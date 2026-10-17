# TraceView and PaintRef (web version)

Plain HTML, CSS and JavaScript. No build step, no dependencies, nothing is uploaded anywhere.

| File | What it is |
|---|---|
| `index.html` | A launcher with two cards |
| `traceview.html` | TraceView: camera + reference image + perspective guides, grid, edge tool, level, measure |
| `paintref.html` | PaintRef: colour match, values view, paint palette, 3D model viewer, construction forms, box and circle in perspective, ellipse practice, value scale |
| `sw.js` | Service worker: after the first visit both apps open without a network |
| `js/core-*.js` | The maths, ported from the Swift/Kotlin versions. Run in Node too |
| `test/*.js` | Maths tests: `node test/core.test.js && node test/model.test.js && node test/shapes.test.js` |

## Putting it on your phone

The camera only works on **https** (or `localhost`). Opening the files from disk will not work. The simplest free options:

1. **GitHub Pages** (private repo is fine on a paid plan; public repos are visible to anyone who has the address): upload this folder, enable Pages, open the address in Safari.
2. **Netlify Drop** (drag the folder onto app.netlify.com/drop) or Cloudflare Pages: gives an https address in a minute.
3. On the same Wi-Fi, for a quick look only: `python3 -m http.server` and open `http://<computer-ip>:8000` on a *computer*. iPhone Safari will refuse the camera on plain http.

Then on the iPhone: open the address in **Safari**, tap Share ▸ **Add to Home Screen**. Do it once for TraceView and once for PaintRef (open each page first, so each gets its own icon).

Nothing needs the App Store, signing, or a cable, and nothing expires after 7 days.

## Known limitations (read these)

- **Not tested on a real iPhone.** It was tested in headless Chromium with a fake camera, and the maths with Node tests. Safari-specific behaviour (camera prompt, full-screen, motion permission, Add to Home Screen) is untested.
- **No exposure lock on iPhone Safari.** The "Lock exposure" switch tells you so. Calibrating on white paper still works.
- **Level / tilt sensor** uses the browser's motion sensors: Safari asks for permission when you turn it on, readings are noisier than the native app, and the sign convention differs by device. If the level reads backwards there is a **flip** switch in TraceView's settings.
- **Keep screen on** needs iOS 16.4 or newer.
- iOS can clear a web app's saved data if you do not open it for a few weeks. Settings are small and quickly re-made; the paint measurements in PaintRef live in the same storage.
- The 3D viewer opens `.glb`, `.gltf` (embedded data only), `.obj` and `.stl`. Colours and textures are not shown, by design.
- Photo picking uses the normal file picker, so you can choose from Photos or Files.
