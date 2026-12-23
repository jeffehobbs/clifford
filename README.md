# Clifford Attractor

An explorer for the Clifford attractor: **https://jeffehobbs.github.io/clifford/**

![Clifford attractor in the Prism scheme](preview.png)

```
x ← sin(a y) + c cos(a x)
y ← sin(b x) + d cos(b y)
```

- Type or drag **a**, **b**, **c** and **d**.
- Press play beside a value to sweep it through a range. Set where the range starts and ends and how many seconds a round trip takes. Any mix of the four can run at once.
- Pick from 12 color schemes, which recolor the whole page. Color by density, or by how far each point jumped.
- Drag to pan, scroll or pinch to zoom, double-click to zoom in.
- Press **Play sound** to hear the shape. See below.
- The address bar holds the values, ranges, colors and tuning, so any view can be linked. Images save as PNG.

Keys: `Space` animate or stop, `M` sound, `R` surprise, `H` hide controls, `0` reset view.

## Sound

One slow walker plays the same equations the picture is made from.

| Value | What it does to the music |
| --- | --- |
| x | Pitch and stereo position: left is low |
| y | Brightness: higher on the picture is brighter |
| jump length | Loudness; a very short hop holds the last note |
| a | Size of the fifth, from 720 cents at 1, through 703 at 1.5, to 686 at 2 |
| b | Pace |
| c | Range of the melody |

- **Tuning.** With "Follows a", the scale is a chain of five of those fifths, so sweeping a slides it from five equal steps per octave to nearly seven. The overtones of every tone are bent by the same amount, which keeps chords smooth in tunings that would otherwise sound sour. The other tunings are fixed: overtones 8 to 14, a septimal five-note scale, and a Bohlen–Pierce scale that repeats at 3:1 with odd overtones only.
- **Form.** Every eight notes the walk restarts from the same point, and after four rounds it moves on and the root may change. While a value sweeps, the phrase mutates, last notes first, because small changes grow with each step. A second voice plays the same phrase at a third of the speed.

`music.js` picks the notes and `sound.js` plays them with Web Audio.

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
