// WebGL2 density renderer. A quarter million points walk the attractor in the
// vertex shader; every landing is added to a float buffer, which is then toned and colored.
import { extent } from './math.js';

const COUNT = 1 << 18;
const HITS_PER_PIXEL = 1500; // a still picture is finished at this average

const WALK_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 p;
uniform vec4 k; uniform vec4 view; uniform vec3 seed; uniform float size, wheel; uniform int warm;
uniform highp sampler2D hues;
out vec2 next; out vec2 tint;
vec2 f(vec2 q){ return vec2(sin(k.x*q.y)+k.z*cos(k.x*q.x), sin(k.y*q.x)+k.w*cos(k.y*q.y)); }
void main(){
  vec2 q = p;
  if (seed.z > 0.5) q = fract(p + seed.xy)*4.0-2.0;
  for (int i=0;i<warm;i++) q = f(q);
  next = f(q);
  float far = distance(next,q);
  float t = wheel > 0.0 ? fract(far*wheel) : smoothstep(0.02,0.75,far/(2.0*length(1.0+abs(k.zw))));
  tint = texelFetch(hues,ivec2(int(t*255.0),0),0).yz;
  gl_Position = vec4(next*view.xy+view.zw,0,1);
  gl_PointSize = size;
}`;
const WALK_FS = `#version 300 es
precision highp float;
in vec2 next; in vec2 tint; out vec4 o;
void main(){ o = vec4(1.0,tint,1); }`;
const QUAD_VS = `#version 300 es
void main(){ gl_Position = vec4(vec2((gl_VertexID<<1)&2, gl_VertexID&2)*2.0-1.0,0,1); }`;
const FOLD_FS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D batch, sum; uniform float keep; out vec4 o;
void main(){ ivec2 i=ivec2(gl_FragCoord.xy);
  o = texelFetch(batch,i,0) + keep*texelFetch(sum,i,0); }`;
const TONE_FS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D sum, ramp; uniform float norm; uniform bool byJump; out vec4 o;
vec3 toLab(vec3 c){
  c = mix(c/12.92, pow((c+0.055)/1.055,vec3(2.4)), step(0.04045,c));
  vec3 l = pow(vec3(dot(c,vec3(0.41222,0.53633,0.05145)),dot(c,vec3(0.21190,0.68070,0.10740)),dot(c,vec3(0.08830,0.28172,0.62998))),vec3(1.0/3.0));
  return vec3(dot(l,vec3(0.21045,0.79362,-0.00407)),dot(l,vec3(1.97800,-2.42859,0.45059)),dot(l,vec3(0.02590,0.78277,-0.80868)));
}
vec3 fromLab(vec3 c){
  vec3 l = c.x + vec3(dot(c.yz,vec2(0.39634,0.21580)),dot(c.yz,vec2(-0.10556,-0.06385)),dot(c.yz,vec2(-0.08948,-1.29149)));
  l = l*l*l;
  vec3 r = clamp(vec3(dot(l,vec3(4.07674,-3.30771,0.23097)),dot(l,vec3(-1.26844,2.60976,-0.34132)),dot(l,vec3(-0.00420,-0.70342,1.70761))),0.0,1.0);
  return mix(r*12.92, 1.055*pow(r,vec3(1.0/2.4))-0.055, step(0.0031308,r));
}
void main(){
  vec3 s = texelFetch(sum,ivec2(gl_FragCoord.xy),0).rgb;
  float t = 1.0-exp(-pow(s.r*norm,0.72));
  vec3 c = texture(ramp,vec2(t*0.996+0.002,0.5)).rgb;
  if (byJump && s.r > 0.0) {
    // Density sets lightness, average hue sets color, and color fades out at both ends.
    vec3 lab = toLab(c), paper = toLab(texture(ramp,vec2(0.002,0.5)).rgb);
    float room = clamp(4.0*lab.x*(1.0-lab.x),0.0,1.0);
    lab.yz = mix(paper.yz, s.gb/s.r*room*1.15, smoothstep(0.0,0.25,t));
    c = fromLab(lab);
  }
  o = vec4(c,1);
}`;

export class Renderer {
  constructor(canvas) {
    const gl = (this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' }));
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('unsupported');
    this.canvas = canvas;
    this.fullFloat = !!gl.getExtension('EXT_float_blend');
    this.walk = this.program(WALK_VS, WALK_FS, ['next']);
    this.fold = this.program(QUAD_VS, FOLD_FS);
    this.tone = this.program(QUAD_VS, TONE_FS);
    const seeds = new Float32Array(COUNT * 2).map(Math.random);
    this.buffers = [0, 1, 2].map((i) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, seeds, i ? gl.DYNAMIC_COPY : gl.STATIC_DRAW);
      return b;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    // vaos[0] reads the untouched random seeds; 1 and 2 are the walkers.
    this.vaos = this.buffers.map((b) => {
      const v = gl.createVertexArray();
      gl.bindVertexArray(v);
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      return v;
    });
    this.empty = gl.createVertexArray();
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.feedback = gl.createTransformFeedback();
    this.rampTex = this.texture();
    this.hueTex = this.texture(gl.NEAREST);
    this.cur = 1;
    this.total = 0;
    this.fresh = true;
  }

  program(vs, fs, varyings) {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    if (varyings) gl.transformFeedbackVaryings(p, varyings, gl.SEPARATE_ATTRIBS);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link failed');
    const u = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(p, i);
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  }

  texture(filter = this.gl.LINEAR) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  }

  target(w, h, format, type) {
    const gl = this.gl, tex = this.texture(gl.NEAREST), fb = gl.createFramebuffer();
    gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, gl.RGBA, type, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb };
  }

  resize(w, h) {
    const gl = this.gl;
    this.canvas.width = w;
    this.canvas.height = h;
    for (const t of this.targets || []) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    const batch = this.fullFloat ? [gl.RGBA32F, gl.FLOAT] : [gl.RGBA16F, gl.HALF_FLOAT];
    this.targets = [this.target(w, h, ...batch), this.target(w, h, gl.RGBA32F, gl.FLOAT), this.target(w, h, gl.RGBA32F, gl.FLOAT)];
    this.clear();
  }

  setColors(ramp, hues, wheel) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.rampTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(ramp.buffer));
    gl.bindTexture(gl.TEXTURE_2D, this.hueTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 256, 1, 0, gl.RGBA, gl.FLOAT, hues);
    this.wheel = wheel ? 0.22 : 0; // turns of the wheel per unit of distance
    this.clear(); // hues are baked in as points land
  }

  // New values: scatter the walkers again. If they kept walking from inside a periodic
  // window they would all share one orbit and never spread back out.
  scatter() { this.fresh = true; }
  clear() { this.total = 0; }
  get done() { return this.total > HITS_PER_PIXEL * this.canvas.width * this.canvas.height; }

  // keep: share of the earlier picture carried into this one (1 while still, less in motion).
  accumulate(p, view, passes, keep, size) {
    const gl = this.gl, { width: w, height: h } = this.canvas;
    if (!this.total) keep = 0;
    this.total *= keep;
    gl.viewport(0, 0, w, h);
    const perFold = this.fullFloat ? passes : 1;
    for (let done = 0; done < passes; done += perFold) {
      const { p: prog, u } = this.walk;
      gl.useProgram(prog);
      gl.uniform4f(u.k, p.a, p.b, p.c, p.d);
      gl.uniform4f(u.view, (2 * view.scale) / w, (-2 * view.scale) / h, (-2 * view.scale * view.x) / w, (2 * view.scale * view.y) / h); // y grows downward, like the original picture
      gl.uniform1f(u.size, size);
      gl.uniform1f(u.wheel, this.wheel);
      this.bind(u, { hues: this.hueTex });
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[0].fb);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.feedback);
      for (let i = 0; i < perFold; i++) {
        const out = 3 - this.cur;
        gl.uniform3f(u.seed, Math.random(), Math.random(), this.fresh ? 1 : 0);
        gl.uniform1i(u.warm, this.fresh ? 24 : 0);
        gl.bindVertexArray(this.vaos[this.fresh ? 0 : this.cur]);
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.buffers[out]);
        gl.beginTransformFeedback(gl.POINTS);
        gl.drawArrays(gl.POINTS, 0, COUNT);
        gl.endTransformFeedback();
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
        this.cur = out;
        this.fresh = false;
      }
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      gl.disable(gl.BLEND);

      const [batch, from, to] = this.targets;
      gl.bindVertexArray(this.empty);
      gl.useProgram(this.fold.p);
      this.bind(this.fold.u, { batch: batch.tex, sum: from.tex });
      gl.uniform1f(this.fold.u.keep, done ? 1 : keep);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.targets = [batch, to, from];
    }
    this.total += COUNT * passes;
  }

  bind(u, map) {
    const gl = this.gl;
    Object.entries(map).forEach(([name, tex], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(u[name], i);
    });
    gl.activeTexture(gl.TEXTURE0);
  }

  present(p, view, exposure, byJump) {
    const gl = this.gl, { p: prog, u } = this.tone, [ex, ey] = extent(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.bindVertexArray(this.empty);
    gl.useProgram(prog);
    this.bind(u, { sum: this.targets[1].tex, ramp: this.rampTex });
    // Hits relative to an even spread over the attractor's box, so zoom and time don't change brightness.
    gl.uniform1f(u.norm, ((4 * ex * ey * view.scale ** 2) / Math.max(1, this.total)) * 0.22 * 2 ** exposure);
    gl.uniform1i(u.byJump, byJump ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
