# Clifford Attractor

An explorer for the Clifford attractor: **https://jeffehobbs.github.io/clifford/**

![Clifford attractor in the Night prism scheme](preview.png)

```
x ← sin(a y) + c cos(a x)
y ← sin(b x) + d cos(b y)
```

- Type or drag **a**, **b**, **c** and **d**.
- Press play beside a value to sweep it through a range. Set where the range starts and ends and how many seconds a round trip takes. Any mix of the four can run at once.
- Pick from 12 color schemes, which recolor the whole page. Color by density, or by how far each point jumped.
- Drag to pan, scroll or pinch to zoom, double-click to zoom in.
- Press **Play sound** to hear the shape. See below.
- The address bar holds the values, ranges, colors and sound settings, so any view can be linked. Images save as PNG.
- **Full screen** leaves only the picture. iPhone Safari has no full screen for pages, so use Share, Add to Home Screen there.

Keys: `Space` animate or stop, `M` sound, `R` surprise, `F` full screen, `H` hide controls, `0` reset view.

## Sound

| Value | What it does to the music |
| --- | --- |
| a | Size of the fifth, from 720 cents at 1, through 703 at 1.5, to 686 at 2 |
| b | Pace |
| c | Range of the melody |
| d | Tone, from pure near 0 to bright at 2.5; when negative, the lower voice plays upside down |

**Curves** (the default) sings the lines you can see. The bright edges are creases, where the map folds the plane over itself. They are the images of the curve where the map's Jacobian determinant is zero, so `curve.js` walks along that curve and pushes each point through the map one to four times.

- Height is pitch, quantized to the scale. A note lasts until the line reaches the next step, so steep stretches run and crests linger. Left and right set the stereo position.
- Each crease is a section of four phrases, A A B A. B continues along the crease from where A stopped, over a new root. Every phrase closes on a root or fifth.
- A plucked lower voice follows the same line at half speed, keeping to roots and fifths.
- The line is traced again for every note, so a sweep bends the melody as it bends the picture.

**Jumps** plays one note per step of the equations, which sounds close to a random walk. x is pitch and stereo position, y is brightness, and jump length is loudness. Every eight notes the walk restarts from the same point, and after four rounds it moves on. A second voice plays the same phrase at a third of the speed.

**Tuning.** With "Follows a", the scale is a chain of five of those fifths, so sweeping a slides it from five equal steps per octave to nearly seven. The overtones of every tone are bent by the same amount, which keeps chords smooth in tunings that would otherwise sound sour. The other tunings are fixed: overtones 8 to 14, a septimal five-note scale, and a Bohlen–Pierce scale that repeats at 3:1 with odd overtones only.

`curve.js` and `music.js` pick the notes and `sound.js` plays them with Web Audio.

## How it works

Plain HTML, CSS and JavaScript with no build step. About 260,000 points walk the map in a WebGL 2 vertex shader (`renderer.js`), and each landing is added to a float texture. A final pass turns visit counts into tone and color. A still picture keeps gathering points until it averages 1,500 per pixel.

It needs a local server, since it uses JavaScript modules:

```
python3 -m http.server
node dev/math-test.mjs
```

Pushing to `main` redeploys the site.

## Credits

- The opening view recreates [Clifford_att1.png](https://commons.wikimedia.org/wiki/File:Clifford_att1.png) by Yami89 (public domain), as shown in [Alexandria Jones and the Strange Attractor](https://denisegaskins.com/alexandria-jones-and-the-strange-attractor/) by Denise Gaskins.
- Equations attributed to Clifford Pickover. Several shapes and the density approach come from [Paul Bourke](https://paulbourke.net/fractals/clifford/).
- Jump-length coloring follows [Clifford and de Jong Attractors: Revised coloring](https://observablehq.com/@rreusser/clifford-and-de-jong-attractors-revised-coloring) by Ricky Reusser, reimplemented in OKLab.
