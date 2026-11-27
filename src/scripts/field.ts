const stage = document.querySelector<HTMLElement>('[data-field-stage]');
const glCanvas = document.querySelector<HTMLCanvasElement>('#field-light');
const mistCanvas = document.querySelector<HTMLCanvasElement>('#field-mist');

if (stage && glCanvas && mistCanvas) {
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reducedQuery.matches;

  const portals = [...stage.querySelectorAll<HTMLAnchorElement>('[data-portal]')];

  let W = innerWidth;
  let H = innerHeight;
  let pointerX = 0.5;
  let pointerY = 0.42;
  let prevPointerPxX = 0;
  let prevPointerPxY = 0;
  let smoothX = 0.5;
  let smoothY = 0.42;
  let pointerActive = false;
  let pressing = false;

  // Inner dawn glow that breathes out when the smoke loosens
  let releaseX = 0.5;
  let releaseY = 0.42;
  let releaseEnergy = 0;

  // ---------------------------------------------------------------------------
  // 1. WebGL Twilight Horizon Background (deep quiet space to frame the smoke)
  // ---------------------------------------------------------------------------
  const gl = glCanvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    powerPreference: 'low-power',
  });

  let drawLight = (_elapsed: number) => {};
  let resizeLight = () => {};

  if (gl) {
    const vertSrc = `
      attribute vec2 a_pos;
      void main() {
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }
    `;
    const fragSrc = `
      precision highp float;
      uniform vec2 u_res;
      uniform float u_time;
      uniform vec2 u_pointer;
      uniform vec2 u_release;
      uniform float u_energy;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.02 + vec2(11.3, 6.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv = gl_FragCoord.xy / u_res;
        float aspect = u_res.x / max(u_res.y, 1.0);
        vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
        vec2 ptr = (u_pointer - 0.5) * vec2(aspect, 1.0);
        vec2 rel = (u_release - 0.5) * vec2(aspect, 1.0);

        float t = u_time * 0.032;
        float cloud = fbm(p * 1.55 + vec2(t * 0.35, -t * 0.14));
        float horizon = -0.14 + sin(p.x * 1.2 + t * 0.6) * 0.022;

        // Deeper dark backdrop so the dense humanoid smoke silhouette stands out dramatically
        vec3 abyss     = vec3(0.024, 0.038, 0.052);
        vec3 deepSlate = vec3(0.075, 0.130, 0.160);
        vec3 mistTeal  = vec3(0.145, 0.215, 0.245);
        vec3 amberGlow = vec3(0.88, 0.70, 0.45);

        vec3 col = mix(abyss, deepSlate, clamp(0.35 + (1.0 - uv.y) * 0.32 + cloud * 0.35, 0.0, 1.0));
        col = mix(col, mistTeal, smoothstep(0.38, 0.82, cloud) * 0.38);

        // Subtle distant low horizon glow
        float hBand = exp(-abs(p.y - horizon) * 7.5);
        col += amberGlow * hBand * (0.08 + 0.08 * exp(-p.x * p.x * 1.2));

        // Soft backlighting behind the central figure
        float figureBacklight = exp(-length(vec2(p.x * 1.5, (p.y - 0.08) * 1.35)) * 2.1);
        col += vec3(0.18, 0.24, 0.26) * figureBacklight * 0.32;

        // Subtle pointer presence glow
        float ptrAura = exp(-dot(p - ptr, p - ptr) * 6.0);
        col += vec3(0.28, 0.34, 0.36) * ptrAura * 0.12;

        // Warm bloom when the figure disperses on click
        float relDist = length(p - rel);
        float relWave = exp(-relDist * relDist * (2.8 - u_energy * 0.9));
        col += amberGlow * relWave * 0.26 * u_energy;

        float vig = 1.0 - 0.44 * pow(length((uv - 0.5) * 1.28), 1.65);
        col *= vig;
        col += (hash(gl_FragCoord.xy + floor(u_time * 16.0)) - 0.5) * 0.01;

        gl_FragColor = vec4(col, 1.0);
      }
    `;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sh) || 'Shader compile error');
      }
      return sh;
    };

    try {
      const prog = gl.createProgram()!;
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, vertSrc));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragSrc));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error('Shader link failed');
      }
      gl.useProgram(prog);

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW
      );
      const posLoc = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      const uRes = gl.getUniformLocation(prog, 'u_res');
      const uTime = gl.getUniformLocation(prog, 'u_time');
      const uPointer = gl.getUniformLocation(prog, 'u_pointer');
      const uRelease = gl.getUniformLocation(prog, 'u_release');
      const uEnergy = gl.getUniformLocation(prog, 'u_energy');

      resizeLight = () => {
        const dpr = Math.min(devicePixelRatio || 1, 1.5);
        glCanvas.width = Math.max(1, Math.round(W * dpr));
        glCanvas.height = Math.max(1, Math.round(H * dpr));
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
      };

      drawLight = (elapsed: number) => {
        gl.uniform2f(uRes, glCanvas.width, glCanvas.height);
        gl.uniform1f(uTime, elapsed);
        gl.uniform2f(uPointer, smoothX, 1 - smoothY);
        gl.uniform2f(uRelease, releaseX, 1 - releaseY);
        gl.uniform1f(uEnergy, releaseEnergy);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      };

      glCanvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        glCanvas.hidden = true;
      });
    } catch {
      glCanvas.hidden = true;
    }
  } else {
    glCanvas.hidden = true;
  }

  // ---------------------------------------------------------------------------
  // 2. Dense, Slightly Humanoid Smoke Cloud (略微人形、浓浓一团)
  // ---------------------------------------------------------------------------
  const ctx = mistCanvas.getContext('2d');

  // Soft multi-lobe smoke puff sprite (no hard circle edges, lush overlapping core)
  const makeSmokeSprite = (rgb: string, peak: number) => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const s = c.getContext('2d')!;
    const lobes: [number, number, number, number][] = [
      [64, 64, 58, 1.0],
      [52, 58, 42, 0.55],
      [76, 68, 40, 0.5],
      [62, 50, 38, 0.45],
    ];
    for (const [cx, cy, r, w] of lobes) {
      const g = s.createRadialGradient(cx, cy, 0, cx, cy, r);
      const a = peak * w;
      g.addColorStop(0, `rgba(${rgb}, ${(a * 0.72).toFixed(3)})`);
      g.addColorStop(0.28, `rgba(${rgb}, ${(a * 0.36).toFixed(3)})`);
      g.addColorStop(0.58, `rgba(${rgb}, ${(a * 0.11).toFixed(3)})`);
      g.addColorStop(0.84, `rgba(${rgb}, ${(a * 0.018).toFixed(3)})`);
      g.addColorStop(1, `rgba(${rgb}, 0)`);
      s.fillStyle = g;
      s.beginPath();
      s.arc(cx, cy, r, 0, Math.PI * 2);
      s.fill();
    }
    return c;
  };

  const coreSprite = makeSmokeSprite('226, 230, 228', 0.90);
  const veilSprite = makeSmokeSprite('188, 206, 214', 0.82);
  const warmSprite = makeSmokeSprite('238, 222, 196', 0.84);

  const gauss = () => {
    const u = Math.max(1e-6, Math.random());
    const v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  // Sample a recognizable, organic upper-body humanoid silhouette in normalized space:
  // nx in roughly [-0.55, 0.55], ny in [-0.95 (crown of head) .. +0.85 (dissolving lower torso)]
  type Zone = 'head' | 'neck' | 'shoulder' | 'arm' | 'torso' | 'aura';
  const sampleHumanoidPoint = (idx: number, total: number): { nx: number; ny: number; zone: Zone } => {
    const r = idx / total;

    // 1. Head: clear contemplative oval silhouette above a distinct neck gap
    if (r < 0.21) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.pow(Math.random(), 0.45) * 0.96;
      const nx = Math.cos(ang) * rad * 0.165 + gauss() * 0.014 + 0.008;
      const ny = -0.71 + Math.sin(ang) * rad * 0.215 + gauss() * 0.014;
      return { nx, ny, zone: 'head' };
    }

    // 2. Neck: slender misty throat so head/shoulder negative space reads clearly
    if (r < 0.26) {
      const nx = gauss() * 0.044;
      const ny = -0.45 + (Math.random() - 0.5) * 0.13;
      return { nx, ny, zone: 'neck' };
    }

    // 3. Defined sloping shoulders & collarbone arch
    if (r < 0.46) {
      const u = (Math.random() * 2 - 1) * 1.02;
      const droop = u * u * 0.145;
      const nx = u * 0.43 + gauss() * 0.032;
      const ny = -0.34 + droop + gauss() * 0.038;
      return { nx, ny, zone: 'shoulder' };
    }

    // 4. Subtle hanging upper arms framing the torso
    if (r < 0.60) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const t = Math.random(); // 0 = shoulder joint, 1 = forearm dissolving into mist
      const ny = -0.20 + t * 0.72;
      const armCenter = side * (0.37 + Math.sin(t * 1.4) * 0.055);
      const nx = armCenter + gauss() * (0.048 + t * 0.02);
      return { nx, ny: ny + gauss() * 0.025, zone: 'arm' };
    }

    // 5. Dense chest & tapering torso core (浓浓一团的主体)
    if (r < 0.90) {
      const t = Math.random(); // 0 = upper chest, 1 = dissolving lower torso
      const ny = -0.28 + t * 0.96;
      const halfWidth =
        t < 0.48
          ? 0.31 - t * 0.15
          : 0.24 + (t - 0.48) * 0.11;
      const spread = (Math.random() * 2 - 1) * halfWidth;
      const nx = spread * (0.5 + 0.5 * Math.random()) + gauss() * 0.032;
      return { nx, ny: ny + gauss() * 0.028, zone: 'torso' };
    }

    // 6. Quiet outer smoke aura hugging the edges without blurring away the silhouette
    const ny = -0.35 + Math.random() * 1.15;
    const nx = gauss() * (0.26 + Math.max(0, ny + 0.2) * 0.16);
    return { nx, ny, zone: 'aura' };
  };

  const COUNT = 960;
  const particles = Array.from({ length: COUNT }, (_, i) => {
    const { nx, ny, zone } = sampleHumanoidPoint(i, COUNT);
    const tonePick = Math.random();
    const sprite = tonePick < 0.56 ? coreSprite : tonePick < 0.84 ? veilSprite : warmSprite;

    const isCore = zone !== 'aura';
    return {
      nx,
      ny,
      zone,
      sprite,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      hxOff: 0,
      hyOff: 0,
      // Tighter puffs in head/neck/shoulders/arms for unmistakable humanoid form
      r:
        zone === 'head' || zone === 'neck'
          ? 0.058 + Math.random() * 0.052
          : zone === 'arm' || zone === 'shoulder'
            ? 0.066 + Math.random() * 0.062
            : zone === 'torso'
              ? 0.075 + Math.random() * 0.075
              : 0.12 + Math.random() * 0.12,
      a:
        zone === 'head'
          ? 0.105 + Math.random() * 0.065
          : zone === 'torso' || zone === 'shoulder'
            ? 0.092 + Math.random() * 0.065
            : zone === 'arm' || zone === 'neck'
              ? 0.085 + Math.random() * 0.055
              : 0.022 + Math.random() * 0.026,
      ph: Math.random() * Math.PI * 2,
      sp: 0.38 + Math.random() * 0.45,
      orbitR: isCore ? 0.008 + Math.random() * 0.013 : 0.03 + Math.random() * 0.045,
      orbitDir: Math.random() < 0.5 ? 1 : -1,
    };
  });
  type Particle = (typeof particles)[number];

  // Figure center & scale in viewport pixels
  let figCX = W * 0.5;
  let figCY = H * 0.41;
  let figScale = Math.min(W * 0.42, H * 0.34);

  const updateFigureMetrics = () => {
    const mobile = W <= 640;
    figCX = W * 0.5;
    figCY = mobile ? H * 0.33 : H * 0.39;
    figScale = mobile
      ? Math.min(W * 0.52, H * 0.24)
      : Math.min(W * 0.3, H * 0.31, 310);
  };

  const homeOf = (p: Particle, time: number): [number, number] => {
    // Subtle breathing chest lift & gentle internal smoke swirl
    const breath = 1 + Math.sin(time * 0.65) * 0.026;
    const sway = Math.sin(time * 0.32 + p.ny * 1.4) * 0.018;
    const swirlX = Math.cos(time * p.sp * p.orbitDir + p.ph) * p.orbitR;
    const swirlY = Math.sin(time * p.sp * p.orbitDir + p.ph) * p.orbitR * 0.85;

    const sx = (p.nx * breath + sway + swirlX) * figScale;
    const sy = (p.ny * breath + swirlY) * figScale;
    return [figCX + sx, figCY + sy];
  };

  // Smooth, localized parting & gentle curl on click (like dipping a hand into mist)
  const scatter = (px: number, py: number, strength = 1) => {
    const reach = Math.max(96, figScale * 0.46);
    const turn = 0.44 * Math.sin(elapsed * 0.9 + 0.6);
    for (const p of particles) {
      const dx = p.x - px;
      const dy = p.y - py;
      const dist = Math.hypot(dx, dy);
      if (dist > reach * 2.5) continue;
      const falloff = Math.exp(-(dist * dist) / (2 * reach * reach));
      const soft = Math.hypot(dist, 14);
      const norm = soft * Math.hypot(1, turn);
      const impulse = strength * 3.9 * falloff * (0.82 + Math.random() * 0.36);
      p.vx += ((dx - dy * turn) / norm) * impulse;
      p.vy += ((dy + dx * turn) / norm) * impulse;
    }

    releaseX = px / Math.max(W, 1);
    releaseY = py / Math.max(H, 1);
    releaseEnergy = Math.min(1, Math.max(releaseEnergy, 0.72 * strength));
  };

  // Very subtle breath-like wake when cursor glides across the smoke
  const stir = (px: number, py: number, mvx: number, mvy: number) => {
    const speed = Math.min(28, Math.hypot(mvx, mvy));
    if (speed < 1.0) return;
    const radius = Math.max(54, figScale * 0.28);
    for (const p of particles) {
      const dx = p.x - px;
      const dy = p.y - py;
      const d = Math.hypot(dx, dy);
      if (d > radius) continue;
      const w = Math.pow(1 - d / radius, 1.8);
      const radial = w * speed * 0.022;
      const drag = w * 0.042;
      const nx = dx / (d + 1);
      const ny = dy / (d + 1);
      p.vx += nx * radial + mvx * drag;
      p.vy += ny * radial + mvy * drag;
    }
  };

  const resizeMist = (first: boolean) => {
    if (!ctx) return;
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    mistCanvas.width = Math.max(1, Math.round(W * dpr));
    mistCanvas.height = Math.max(1, Math.round(H * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    updateFigureMetrics();
    if (first) {
      for (const p of particles) [p.x, p.y] = homeOf(p, 0);
    }
  };

  const drawMist = (time: number) => {
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';

    for (const p of particles) {
      const [hx, hy] = homeOf(p, time);
      const disp = Math.hypot(p.x - hx, p.y - hy) / Math.max(120, figScale * 0.9);
      // When scattered, wisps billow wider and thin out gently, then thicken as they reform
      const r = p.r * figScale * 1.12 * (1 + disp * 1.45);
      const alpha = Math.min(0.42, (p.a * 1.55) / (1 + disp * 1.85));
      if (alpha < 0.002) continue;
      ctx.globalAlpha = alpha;
      ctx.drawImage(p.sprite, p.x - r, p.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  };

  // ---------------------------------------------------------------------------
  // 3. Animation Loop & Pointer / Touch / Portal Events
  // ---------------------------------------------------------------------------
  let elapsed = 0;
  let lastNow = 0;
  let raf = 0;
  let running = false;

  const tick = (now: number) => {
    const dt = lastNow ? Math.min((now - lastNow) / 1000, 0.05) : 0.016;
    lastNow = now;
    const k = dt * 60;
    elapsed += dt;

    const ptrLerp = 1 - Math.exp(-dt / 0.3);
    smoothX += (pointerX - smoothX) * ptrLerp;
    smoothY += (pointerY - smoothY) * ptrLerp;

    releaseEnergy *= Math.exp(-dt / 2.6);
    if (releaseEnergy < 0.002) releaseEnergy = 0;

    if (pressing && pointerActive) {
      scatter(pointerX * W, pointerY * H, 0.18 * k);
    }

    const damp = Math.pow(0.956, k);
    const hoverBlend = 1 - Math.exp(-dt / 0.35);
    const px = pointerX * W;
    const py = pointerY * H;
    const hoverReach = Math.max(60, figScale * 0.26);

    for (const p of particles) {
      const [hx, hy] = homeOf(p, elapsed);
      let ox = 0;
      let oy = 0;

      // Subtle, whispered parting when hovering over the smoke
      if (pointerActive && !pressing) {
        const dx = hx - px;
        const dy = hy - py;
        const dist = Math.hypot(dx, dy);
        if (dist < hoverReach * 2.0) {
          const amount = hoverReach * 0.20 * Math.exp(-(dist * dist) / (2 * hoverReach * hoverReach));
          const soft = Math.hypot(dist, 16);
          const turn = 0.24 * Math.sin(elapsed * 0.7);
          const norm = soft * Math.hypot(1, turn);
          ox = ((dx - dy * turn) / norm) * amount;
          oy = ((dy + dx * turn) / norm) * amount;
        }
      }

      p.hxOff += (ox - p.hxOff) * hoverBlend;
      p.hyOff += (oy - p.hyOff) * hoverBlend;

      // Unhurried, gradual drift back toward reforming the humanoid silhouette (~6-9s)
      const spring = p.zone === 'aura' ? 0.0020 : 0.0034;
      p.vx = (p.vx + (hx + p.hxOff - p.x) * spring * k) * damp;
      p.vy = (p.vy + (hy + p.hyOff - p.y) * spring * k) * damp;
      p.x += p.vx * k;
      p.y += p.vy * k;
    }

    drawLight(elapsed);
    drawMist(elapsed);

    if (running) {
      raf = requestAnimationFrame(tick);
    }
  };

  const renderStatic = () => {
    drawLight(2.4);
    drawMist(0);
  };

  const start = () => {
    if (running || reduced || document.hidden) return;
    running = true;
    lastNow = 0;
    raf = requestAnimationFrame(tick);
  };

  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };

  const handleResize = (first = false) => {
    const r = stage.getBoundingClientRect();
    W = r.width || innerWidth;
    H = r.height || innerHeight;
    resizeLight();
    resizeMist(first);
    if (!running) renderStatic();
  };

  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (pointerActive && !reduced) {
      stir(x, y, x - prevPointerPxX, y - prevPointerPxY);
    }
    prevPointerPxX = x;
    prevPointerPxY = y;
    pointerX = Math.min(1, Math.max(0, x / Math.max(W, 1)));
    pointerY = Math.min(1, Math.max(0, y / Math.max(H, 1)));
    pointerActive = true;
  });

  stage.addEventListener('pointerdown', (e) => {
    const r = stage.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    prevPointerPxX = x;
    prevPointerPxY = y;
    pointerX = x / Math.max(W, 1);
    pointerY = y / Math.max(H, 1);
    pointerActive = true;
    pressing = true;
    if (!reduced) scatter(x, y, 1.05);
  });

  const endPress = () => {
    pressing = false;
  };
  window.addEventListener('pointerup', endPress);
  window.addEventListener('pointercancel', endPress);
  window.addEventListener('blur', () => {
    pressing = false;
    pointerActive = false;
  });
  stage.addEventListener('pointerleave', () => {
    pointerActive = false;
    pressing = false;
  });

  portals.forEach((link) => {
    link.addEventListener('click', (e) => {
      if (
        reduced ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey ||
        e.button !== 0
      ) {
        return;
      }
      e.preventDefault();
      const href = link.getAttribute('href');
      if (!href) return;
      scatter(figCX, figCY, 1.15);
      stage.classList.add('is-leaving');
      window.setTimeout(() => {
        window.location.href = href;
      }, 280);
    });
  });

  handleResize(true);
  if (reduced) {
    renderStatic();
  } else {
    start();
  }

  new ResizeObserver(() => handleResize(false)).observe(stage);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else start();
  });
  reducedQuery.addEventListener('change', () => {
    reduced = reducedQuery.matches;
    if (reduced) {
      stop();
      renderStatic();
    } else {
      start();
    }
  });
}
