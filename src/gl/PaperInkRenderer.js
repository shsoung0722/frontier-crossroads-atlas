// ============================================================================
// WebGL2 Xuan-Paper & Sumi-e Full-Screen Cartographic Shader Renderer
// ----------------------------------------------------------------------------
// Composites the 4400x2800 eroded sumi-e terrain plates with multi-scale
// seamless Hanji/Xuan paper albedo & tangent-space normal maps (no shower-door
// artifacts at 1x..45x zoom), real-time season morphing (thaw <-> freeze),
// style switching (수묵담채 / 순수 수묵 / 야경 먹지), and subtle drifting
// mountain valley mist (운무). Gracefully falls back to Canvas2D if WebGL2
// is unavailable.
// ============================================================================

const VERT_SRC = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTexThaw;
uniform sampler2D uTexFreeze;
uniform sampler2D uTexPure;
uniform sampler2D uPaperAlbedo;
uniform sampler2D uPaperNormal;
uniform sampler2D uDemPacked;

uniform vec2 uViewport;     // canvas CSS px
uniform vec2 uCameraCenter; // world km (cx, cy)
uniform float uPxPerKm;     // screen px per world km
uniform float uZoom;        // zoom factor (1.0 .. 45.0)
uniform float uSeasonMix;   // 0.0 = thaw, 1.0 = freeze
uniform float uStyleMode;   // 0 = damchae, 1 = pure ink, 2 = night ink
uniform float uMistAmt;     // 0.0 .. 1.0
uniform float uContourMix;  // 0.0 = OFF (default), 1.0 = ON (Tanaka illuminated contours!)
uniform float uTime;        // seconds

const vec2 WORLD_SIZE = vec2(2200.0, 1400.0);

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbmMist(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.05;
    a *= 0.5;
  }
  return s;
}

// Anti-aliased iso-contour band using screen-space derivatives (fwidth)
float contourLine(float elevM, float interval, float widthPx) {
  float scaled = elevM / interval;
  float dist = abs(fract(scaled - 0.5) - 0.5);
  float fw = max(fwidth(scaled), 1e-4);
  return 1.0 - smoothstep(0.0, fw * widthPx, dist);
}

void main() {
  // Screen pixel -> World km coordinate (Y down)
  vec2 screenPx = vec2(vUv.x * uViewport.x, (1.0 - vUv.y) * uViewport.y);
  vec2 worldKm = uCameraCenter + (screenPx - uViewport * 0.5) / uPxPerKm;
  vec2 mapUv = worldKm / WORLD_SIZE;

  // Dual-scale seamless Hanji paper coordinates (prevents blur at 30x & prevents shower-door!)
  float logZ = clamp(log2(max(1.0, uZoom)), 0.0, 5.5);
  float oct0 = floor(logZ * 0.55);
  float octFrac = fract(logZ * 0.55);
  float tileScale0 = pow(2.0, oct0) * 0.0022;
  float tileScale1 = pow(2.0, oct0 + 1.0) * 0.0022;

  vec2 pUv0 = worldKm * tileScale0;
  vec2 pUv1 = worldKm * tileScale1 + vec2(0.373, 0.619);
  vec3 pAlb = mix(texture(uPaperAlbedo, pUv0).rgb, texture(uPaperAlbedo, pUv1).rgb, octFrac);
  vec3 pNrm0 = texture(uPaperNormal, pUv0).rgb * 2.0 - 1.0;
  vec3 pNrm1 = texture(uPaperNormal, pUv1).rgb * 2.0 - 1.0;
  vec3 pNrm = normalize(mix(pNrm0, pNrm1, octFrac));

  // Outside the 2200x1400 map sheet: antique silk brocade mounting margin (고견 표구 여백)
  if (mapUv.x < 0.0 || mapUv.x > 1.0 || mapUv.y < 0.0 || mapUv.y > 1.0) {
    float borderDist = max(max(-mapUv.x, mapUv.x - 1.0), max(-mapUv.y, mapUv.y - 1.0));
    vec3 mountCol = (uStyleMode > 1.5)
      ? vec3(0.06, 0.08, 0.09)
      : vec3(0.655, 0.578, 0.448) * (0.92 + 0.14 * pAlb.r);
    float shadow = smoothstep(0.0, 0.025, borderDist);
    mountCol *= mix(0.80, 1.0, shadow);
    fragColor = vec4(mountCol, 1.0);
    return;
  }

  // Sample 4K baked terrain plates
  vec3 colThaw = texture(uTexThaw, mapUv).rgb;
  vec3 colFreeze = texture(uTexFreeze, mapUv).rgb;
  vec3 colPure = texture(uTexPure, mapUv).rgb;
  vec4 dem = texture(uDemPacked, mapUv); // r=elev, g=slope, b=water, a=ao

  // Blend style (Damchae vs Pure Sumi-e) & season (Thaw <-> Freeze)
  vec3 damCol = mix(colThaw, colFreeze, uSeasonMix);
  float lumaF = dot(colFreeze, vec3(0.299, 0.587, 0.114));
  vec3 pureFreeze = mix(vec3(lumaF) * vec3(1.01, 0.99, 0.95), colPure, 0.28);
  vec3 pureCol = mix(colPure, pureFreeze, uSeasonMix);

  float pureWeight = clamp(1.0 - abs(uStyleMode - 1.0), 0.0, 1.0);
  vec3 col = mix(damCol, pureCol, pureWeight);

  // Seamless high-zoom antique silk (고견) ground transition (5.5x -> 14.5x):
  // Dissolves magnified 4K macro brush smudges into crisp live multi-octave silk fibers
  // calibrated to Combination Y plate borders so feathered settlement scrolls melt seamlessly!
  float closeMix = smoothstep(5.5, 14.5, uZoom);
  if (closeMix > 0.001 && uStyleMode < 1.5) {
    vec3 warmPaper = mix(vec3(0.718, 0.636, 0.486), vec3(0.706, 0.728, 0.764), uSeasonMix);
    vec3 purePaper = mix(vec3(0.718, 0.670, 0.558), vec3(0.714, 0.712, 0.692), uSeasonMix);
    vec3 paperSheet = mix(warmPaper, purePaper, pureWeight);
    // Subtle organic plain-weave silk modulation from multi-octave paper albedo
    paperSheet *= mix(vec3(0.955, 0.948, 0.935), vec3(1.036, 1.030, 1.018), pAlb);
    // Gentle elevation warmth (hills slightly deeper aged ochre, lowlands warm antique silk)
    float hillTint = smoothstep(0.24, 0.72, dem.r);
    paperSheet = mix(paperSheet, paperSheet * vec3(0.948, 0.932, 0.896), hillTint * (1.0 - pureWeight * 0.55) * 0.65);
    // Preserve continuous mineral stone-blue (화청·석청) river wash underneath bridges & ports
    float riverMask = smoothstep(0.20, 0.62, dem.b);
    vec3 riverWashThaw = mix(vec3(0.558, 0.632, 0.618), vec3(0.628, 0.614, 0.562), pureWeight);
    vec3 riverWashFreeze = mix(vec3(0.695, 0.742, 0.778), vec3(0.705, 0.705, 0.695), pureWeight);
    vec3 riverWash = mix(riverWashThaw, riverWashFreeze, uSeasonMix);
    paperSheet = mix(paperSheet, riverWash * mix(0.96, 1.03, pAlb.g), riverMask * 0.78);
    // Dissolve blurry 4K strokes while letting soft regional color memory breathe through
    col = mix(col, paperSheet, closeMix * 0.88);
  }

  // Subtle multi-scale silk-weave embossing & raking oblique light (315 deg)
  vec3 lightDir = normalize(vec3(-0.48, -0.42, 0.77));
  float ndl = dot(pNrm, lightDir);
  float toothDetail = mix(0.976, 1.024, pAlb.g);
  float zoomPaperBoost = smoothstep(1.2, 12.0, uZoom);
  col *= mix(1.0, toothDetail * (0.956 + 0.088 * ndl), 0.34 + 0.52 * zoomPaperBoost);

  // Gentle water surface shimmer in thaw mode (using dem.b water mask!)
  if (dem.b > 0.35 && uSeasonMix < 0.85) {
    float ripple = sin(worldKm.x * 0.45 + worldKm.y * 0.25 + uTime * 0.9) * 0.5 + 0.5;
    col += vec3(0.010, 0.015, 0.014) * ripple * dem.b * (1.0 - uSeasonMix) * (1.0 - pureWeight * 0.6);
  }

  // Optional drifting mountain valley mist (운무 — calibrated to antique silk luminance)
  if (uMistAmt > 0.01) {
    float valleyMask = smoothstep(0.24, 0.38, dem.r) * smoothstep(0.68, 0.42, dem.r) * smoothstep(0.88, 0.45, dem.a);
    float drift = fbmMist(worldKm * 0.011 + vec2(uTime * 0.016, -uTime * 0.007));
    float mist = valleyMask * smoothstep(0.36, 0.78, drift) * uMistAmt * 0.30 * smoothstep(10.0, 2.0, uZoom);
    vec3 mistCol = mix(vec3(0.835, 0.775, 0.648), vec3(0.815, 0.842, 0.872), uSeasonMix);
    col = mix(col, mistCol, mist);
  }

  // Night Ink Scroll mode (야경 먹지 / 금니·청묵 야간 모드)
  if (uStyleMode > 1.5) {
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    float inkAmt = clamp(1.0 - luma, 0.0, 1.0);
    vec3 nightBase = vec3(0.085, 0.115, 0.130) * (0.92 + 0.18 * pAlb.r);
    vec3 nightInk  = vec3(0.68, 0.76, 0.74);
    vec3 nightWater = vec3(0.11, 0.21, 0.27);
    vec3 nightClose = mix(nightBase, nightWater, smoothstep(0.20, 0.62, dem.b) * 0.62);
    col = mix(nightBase, nightInk, pow(inkAmt, 0.78) * 0.86);
    col = mix(col, nightWater, dem.b * 0.62);
    col = mix(col, nightClose, closeMix * 0.84);
    col += vec3(0.032, 0.026, 0.019) * max(0.0, ndl - 0.52);
  }

  // --- OPTIONAL TANAKA (1950) ILLUMINATED TOPOGRAPHIC CONTOURS (Layer Toggle, Default OFF!) ---
  if (uContourMix > 0.01) {
    float elevM = (dem.r * 1.35 - 0.25) * 3200.0;
    float dryMask = smoothstep(0.55, 0.12, dem.b) * smoothstep(25.0, 75.0, elevM);
    if (dryMask > 0.01) {
      // Compute terrain aspect from 2200x1400 DEM for authentic NW-lit Tanaka shading
      vec2 texel = 1.0 / WORLD_SIZE;
      float hL = texture(uDemPacked, mapUv - vec2(texel.x, 0.0)).r;
      float hR = texture(uDemPacked, mapUv + vec2(texel.x, 0.0)).r;
      float hU = texture(uDemPacked, mapUv - vec2(0.0, texel.y)).r;
      float hD = texture(uDemPacked, mapUv + vec2(0.0, texel.y)).r;
      vec2 grad = vec2(hR - hL, hD - hU);
      float gLen = length(grad);
      vec2 dir = gLen > 1e-5 ? (grad / gLen) : vec2(0.0, 0.0);
      // Light from NW (-0.707, -0.707): dot > 0 means NW sunlit (ivory highlight), < 0 means SE shadow (sepia ink)
      float tanakaLit = clamp(dot(-dir, normalize(vec2(-0.707, -0.707))) * 0.5 + 0.5, 0.0, 1.0);

      // Zoom-adaptive multi-tier contour intervals (300m index -> 150m -> 75m -> 35m!)
      float c300 = contourLine(elevM, 300.0, 1.75);
      float c150 = contourLine(elevM, 150.0, 1.20) * smoothstep(0.70, 1.45, uZoom);
      float c75  = contourLine(elevM, 75.0,  1.05) * smoothstep(1.90, 3.80, uZoom);
      float c35  = contourLine(elevM, 35.0,  0.95) * smoothstep(4.60, 8.80, uZoom);

      // Gentle attenuation on sheer cliff walls so closely packed lines stay airy
      float cliffEase = smoothstep(0.84, 0.25, dem.g);
      float cWeight = max(
        max(c300 * 0.88, c150 * 0.62),
        max(c75  * 0.46, c35  * 0.34)
      ) * (0.58 + 0.42 * cliffEase) * dryMask * uContourMix;

      if (cWeight > 0.005) {
        bool isNight = uStyleMode > 1.5;
        // Classic antique copperplate / Swiss Tanaka umber-sepia shadow + luminous cream NW rim
        vec3 darkContour = isNight ? vec3(0.42, 0.58, 0.56) : vec3(0.40, 0.23, 0.13);
        vec3 litContour  = isNight ? vec3(0.88, 0.90, 0.82) : vec3(1.00, 0.98, 0.92);
        float litMix = smoothstep(0.36, 0.68, tanakaLit);
        vec3 cCol = mix(darkContour, litContour, litMix);
        float strength = cWeight * mix(0.92, 0.80, litMix);
        col = mix(col, cCol, clamp(strength, 0.0, 0.86));
      }
    }
  }

  // Gentle scroll vignette for museum depth (eases out when zoomed deep into cities)
  vec2 vig = (vUv - 0.5) * 2.0;
  float vigAmt = clamp(dot(vig, vig) * 0.065 * smoothstep(10.0, 1.5, uZoom), 0.0, 0.16);
  col *= (1.0 - vigAmt);

  fragColor = vec4(col, 1.0);
}
`;

export class PaperInkRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    this.fallback2d = null;
    this.images = {};
    this.textures = {};
    this.ready = false;
    this.demData = null; // 2200x1400 RGBA ImageData for instant elevation-at-cursor queries!

    if (this.gl) {
      this._initGL();
    } else {
      this.fallback2d = canvas.getContext('2d');
    }
  }

  _compile(type, src) {
    const gl = this.gl;
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error('Shader compile error: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  _initGL() {
    const gl = this.gl;
    const vs = this._compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = this._compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('Program link error: ' + gl.getProgramInfoLog(prog));
    }
    this.prog = prog;

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.vao = vao;

    this.u = {
      texThaw: gl.getUniformLocation(prog, 'uTexThaw'),
      texFreeze: gl.getUniformLocation(prog, 'uTexFreeze'),
      texPure: gl.getUniformLocation(prog, 'uTexPure'),
      paperAlbedo: gl.getUniformLocation(prog, 'uPaperAlbedo'),
      paperNormal: gl.getUniformLocation(prog, 'uPaperNormal'),
      demPacked: gl.getUniformLocation(prog, 'uDemPacked'),
      viewport: gl.getUniformLocation(prog, 'uViewport'),
      cameraCenter: gl.getUniformLocation(prog, 'uCameraCenter'),
      pxPerKm: gl.getUniformLocation(prog, 'uPxPerKm'),
      zoom: gl.getUniformLocation(prog, 'uZoom'),
      seasonMix: gl.getUniformLocation(prog, 'uSeasonMix'),
      styleMode: gl.getUniformLocation(prog, 'uStyleMode'),
      mistAmt: gl.getUniformLocation(prog, 'uMistAmt'),
      contourMix: gl.getUniformLocation(prog, 'uContourMix'),
      time: gl.getUniformLocation(prog, 'uTime'),
    };
  }

  _loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = (e) => reject(new Error('Failed to load texture: ' + src));
      img.src = src;
    });
  }

  _fitForGPU(img) {
    const gl = this.gl;
    const maxTex = gl ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : 4096;
    if (img.width <= maxTex && img.height <= maxTex) return img;
    const scale = maxTex / Math.max(img.width, img.height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.floor(img.width * scale));
    c.height = Math.max(1, Math.floor(img.height * scale));
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  _uploadTex(img, repeat = false) {
    const gl = this.gl;
    const src = this._fitForGPU(img);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    return tex;
  }

  async loadAssets(assetUrls, onSecondaryLoaded = null) {
    // Critical tier first: fast initial paint on mobile & cellular!
    const [thaw, pAlb, pNrm, demImg] = await Promise.all([
      this._loadImage(assetUrls.thaw),
      this._loadImage(assetUrls.paperAlbedo),
      this._loadImage(assetUrls.paperNormal),
      this._loadImage(assetUrls.demPacked),
    ]);
    this.images = { thaw, freeze: thaw, pure: thaw, pAlb, pNrm, demImg };

    // Extract CPU copy of packed DEM for real-time elevation/slope cursor telemetry!
    const tmp = document.createElement('canvas');
    tmp.width = demImg.width;
    tmp.height = demImg.height;
    const tctx = tmp.getContext('2d', { willReadFrequently: true });
    tctx.drawImage(demImg, 0, 0);
    this.demData = tctx.getImageData(0, 0, demImg.width, demImg.height);

    if (this.gl) {
      this.textures.thaw = this._uploadTex(thaw, false);
      // Bind thaw temporarily until secondary plates finish lazy-loading
      this.textures.freeze = this.textures.thaw;
      this.textures.pure = this.textures.thaw;
      this.textures.paperAlbedo = this._uploadTex(pAlb, true);
      this.textures.paperNormal = this._uploadTex(pNrm, true);
      this.textures.demPacked = this._uploadTex(demImg, false);
    }
    this.ready = true;
    this.secondaryReady = false;

    // Background tier: load freeze & pure-ink plates quietly without blocking first paint
    this._secondaryPromise = Promise.all([
      this._loadImage(assetUrls.freeze),
      this._loadImage(assetUrls.pure),
    ]).then(([freeze, pure]) => {
      this.images.freeze = freeze;
      this.images.pure = pure;
      if (this.gl) {
        this.textures.freeze = this._uploadTex(freeze, false);
        this.textures.pure = this._uploadTex(pure, false);
      }
      this.secondaryReady = true;
      if (onSecondaryLoaded) onSecondaryLoaded();
    }).catch((err) => {
      console.warn('[PaperInkRenderer] Secondary plate load warning:', err);
    });
  }

  async waitForAllAssets() {
    if (this._secondaryPromise) await this._secondaryPromise;
  }

  sampleTerrainAt(wx, wy) {
    if (!this.demData) return { elevM: 0, slope: 0, isWater: false };
    const x = Math.max(0, Math.min(this.demData.width - 1, Math.round(wx)));
    const y = Math.max(0, Math.min(this.demData.height - 1, Math.round(wy)));
    const idx = (y * this.demData.width + x) * 4;
    const d = this.demData.data;
    const hNorm = (d[idx] / 255) * 1.35 - 0.25;
    return {
      elevM: Math.round(hNorm * 3200),
      slope: d[idx + 1] / 255,
      isWater: d[idx + 2] > 128 || hNorm <= 0,
    };
  }

  render(viewW, viewH, dpr, cam) {
    if (!this.ready) return;
    const pw = Math.max(1, Math.round(viewW * dpr));
    const ph = Math.max(1, Math.round(viewH * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }

    if (!this.gl) {
      // Canvas2D graceful fallback
      const ctx = this.fallback2d;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = cam.styleMode === 2 ? '#141c1f' : '#b8a37e';
      ctx.fillRect(0, 0, viewW, viewH);
      const img = cam.seasonMix > 0.5 ? this.images.freeze : (cam.styleMode === 1 ? this.images.pure : this.images.thaw);
      const x0 = viewW / 2 - cam.cx * cam.pxPerKm;
      const y0 = viewH / 2 - cam.cy * cam.pxPerKm;
      ctx.drawImage(img, x0, y0, 2200 * cam.pxPerKm, 1400 * cam.pxPerKm);
      ctx.restore();
      return;
    }

    const gl = this.gl;
    gl.viewport(0, 0, pw, ph);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);

    const bind = (unit, tex, loc) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(loc, unit);
    };
    bind(0, this.textures.thaw, this.u.texThaw);
    bind(1, this.textures.freeze, this.u.texFreeze);
    bind(2, this.textures.pure, this.u.texPure);
    bind(3, this.textures.paperAlbedo, this.u.paperAlbedo);
    bind(4, this.textures.paperNormal, this.u.paperNormal);
    bind(5, this.textures.demPacked, this.u.demPacked);

    gl.uniform2f(this.u.viewport, viewW, viewH);
    gl.uniform2f(this.u.cameraCenter, cam.cx, cam.cy);
    gl.uniform1f(this.u.pxPerKm, cam.pxPerKm);
    gl.uniform1f(this.u.zoom, cam.zoom);
    gl.uniform1f(this.u.seasonMix, cam.seasonMix);
    gl.uniform1f(this.u.styleMode, cam.styleMode);
    gl.uniform1f(this.u.mistAmt, cam.mistAmt);
    gl.uniform1f(this.u.contourMix, cam.contourMix || 0.0);
    gl.uniform1f(this.u.time, cam.time);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
