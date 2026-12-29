# TraceView and PaintRef (web version)

Plain HTML, CSS and JavaScript. No build step, no dependencies, nothing is uploaded anywhere.
Made for **Chrome on Android** (it also runs in other modern browsers).

| File | What it is |
|---|---|
| `index.html` | A launcher with two cards |
| `traceview.html` | TraceView: camera + reference image + perspective guides, grid, edge tool, level, measure, video recording |
| `paintref.html` | PaintRef: colour match, values view, paint palette, 3D model viewer, construction forms, box and circle in perspective, ellipse practice, value scale |
| `sw.js` | Service worker: after the first visit both apps open without a network |
| `js/ui.js` | Shared interface pieces: icons, sheets, panels, back gesture, camera, recording, storage |
| `js/core-*.js` | The maths, ported from the Swift/Kotlin versions. Run in Node too |
| `test/*.js` | Maths tests: `node test/core.test.js && node test/model.test.js && node test/shapes.test.js` |

## Putting it on your phone (Android)

The camera only works on **https** (or `localhost`). Opening the files from disk will not work. Free options:

1. **GitHub Pages**: in this repository go to Settings ▸ Pages, choose "Deploy from a branch", branch `main`, folder `/ (root)`. After a minute the address is shown there (for example `https://<user>.github.io/paint-tools/`). A public repo's Pages site is visible to anyone who has the address.
2. **Netlify Drop** (drag the folder onto app.netlify.com/drop) or Cloudflare Pages: gives an https address in a minute.

Then on the phone:

1. Open the address in **Chrome** (not the built-in Mi Browser; Chrome's camera and recording support is the one tested).
2. Open TraceView, tap Chrome's **⋮** menu ▸ **Add to Home screen** (or **Install app**). Do the same on the PaintRef page, so each gets its own icon.
3. The first time a tool uses the camera, Chrome asks for permission. Allow it.

On Xiaomi phones (HyperOS / MIUI), battery saving can stop the camera when the screen turns off. If recordings stop by themselves, set Chrome's battery use to **No restrictions** (Settings ▸ Apps ▸ Chrome ▸ Battery saver).

## Recording while you trace

The red **●** button in TraceView's top bar (also shown in tracing mode) records a video of **the camera only**: your paper and hands, without the reference image or guides on top.

- Tap **●** to start; a red timer shows the length and size. Tap **■** (or the timer) to stop.
- When you stop, you can watch it, **Save to phone** (goes to Downloads; Gallery and Files show it) or **Share…** (send it to Google Photos, a messaging app, etc.).
- The video is kept in the app until you record again or delete it, even if you close the app. Reopen it from **⋯ ▸ Last recording**.
- Quality is set in **⋯ ▸ Recording**: *Standard* (about 40 MB a minute) or *Smaller file* (about 11 MB a minute).
- The screen is kept on while recording. Leaving the app (or the screen turning off) stops the recording and keeps what was recorded.
- Keep the phone in one orientation while recording.
- There is no sound.
- Videos are MP4 when the browser can make MP4 (recent Chrome can), otherwise WebM.

## Tracing with the paper flat on the table

You don't have to hold the phone straight above the paper. Lay the paper flat, lean the phone against something so the **whole sheet** is in view, then use TraceView ▸ **Tools ▸ Mark the paper corners**.

- The app looks for the sheet by itself (a light sheet on a darker surface works best). Drag any dot that is off; a magnifier shows the exact corner. **Find paper** tries again.
- Set the paper size (A4, A3, A5, Letter, Square) and Upright or Sideways, so the picture keeps its true proportions. **Turn** moves the top of the drawing (yellow edge) to the next side.
- Tap **Done**. The image now lies on the sheet in perspective, and moving, pinching and turning it happen on the paper.
- The corners don't follow the paper: **keep the phone and the paper still** (tape the sheet down). If something moves, the teal outline no longer matches the sheet; tap **On paper · adjust** to fix it.
- **Turn off** goes back to the flat image, which stays where you left it.

## Curved (fisheye) perspective

Guides ▸ **Curved** draws curvilinear perspective, the wide-angle style used by urban sketchers such as Paul Heaston: straight edges bow into curves so a whole room or street fits on one page.

- **5 point (wall)**: you face a wall straight on. Edges going away from you meet at the centre; the rest curve to points left, right, above and below, on the dotted circle of vision.
- **4 point (corner)**: you face a corner. Two points on the horizon, plus one above and one below.
- Drag the **white dot** to move the view, and the **tab** to tilt it: the horizon goes below the centre and smiles when you look up, above and frowns when you look down. In 4 point, drag the **coloured dot** to turn the corner.
- **Lens** sets how much of the scene fits across the screen (120°–240°). Around 180° puts the side points at the edges of the page.
- The guides use an equidistant fisheye projection, so every curve is the true path of a straight edge. Lines stop a little past the circle of vision, so nothing behind you is drawn.
- **Box in curved perspective**: in PaintRef ▸ Box and circle, choose **Curved**. The box is a real 3D box standing on the floor (the guides' eye level is 1.6 m above it), and every edge bends through the same lens as the guide lines. Drag the ring to slide it across the floor (towards the horizon is farther away), drag the orange dots to make it wider, deeper or taller, or use the **Width / Depth / Height** sliders (Left / Right / Height in 4 point). Circles on the faces and hidden edges work too, and so does a circle on the floor or a wall.

## Getting around

- **Back gesture**: closes the open sheet, leaves tracing mode or a tool, and in PaintRef returns to the list of tools.
- **ⓘ button** in the top bar: shows or hides the longer explanations in the panels.
- **Panels in PaintRef**: tap the grab bar at the top of a panel (or swipe it down) to tuck it away and see more of the screen.
- **Undo**: Reset, Center, Reset guide positions, Reset shape and resetting a paint show an Undo button for a few seconds.
- **Tracing mode** (the Trace button) hides the controls and locks the image and guides so a resting hand can't move them. Tap Exit, or go back, to leave; the locks go back to how they were.
- The reference image is shared between TraceView and PaintRef and kept between visits.

## Known limitations (read these)

- **Tested in desktop Chrome at phone size with a fake camera**, and the maths with Node tests. Not tested on a real phone: the camera, recording, motion sensor and Add to Home screen need checking on the device.
- **Level / tilt sensor** uses the browser's motion sensors: readings are noisier than a native app, and the sign convention differs by device. If the level reads backwards there is a **flip** switch in TraceView's Tools.
- **Exposure lock** depends on the phone's camera driver. Chrome on Android usually supports it; if not, the switch says so. Calibrating on white paper still works.
- Page zoom is turned off because pinching is used to resize the image and models.
- The browser can clear a web app's saved data if it is not opened for a long time or the phone runs low on storage. Settings are small and quickly re-made; the paint measurements in PaintRef and an unsaved recording live in the same storage.
- The 3D viewer opens `.glb`, `.gltf` (embedded data only), `.obj` and `.stl`. Colours and textures are not shown, by design.
- Photo picking uses the normal file picker, so you can choose from Gallery, Google Photos or Files.
