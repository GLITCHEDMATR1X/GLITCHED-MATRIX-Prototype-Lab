// A small 360° viewer. Nothing large is fetched until a view is opened. No libraries.
(() => {
  const grid = document.getElementById('panoGrid');
  const box = document.getElementById('panoViewer');
  if (!grid || !box) return;
  const canvas = box.querySelector('canvas');
  const title = box.querySelector('.pano-title');
  const note = box.querySelector('.pano-note');
  const HINT = window.matchMedia('(pointer: coarse)').matches ? 'Drag to look · pinch to zoom' : note.textContent;
  const fingers = new Map();
  let spread = 0;
  let gl = null, ready = false, yaw = 0, pitch = 0, fov = 80, wanted = '', opener = null, queued = false;

  const VERT = 'attribute vec2 p; varying vec2 v; void main(){ v = p; gl_Position = vec4(p, 0.0, 1.0); }';
  const FRAG = 'precision highp float; varying vec2 v; uniform sampler2D t; uniform float yaw, pitch, k, aspect;'
    + 'void main(){ vec3 d = normalize(vec3(v.x * k * aspect, v.y * k, 1.0));'
    + 'float c = cos(pitch), s = sin(pitch); d = vec3(d.x, d.y * c + d.z * s, d.z * c - d.y * s);'
    + 'float a = atan(d.x, d.z) + yaw, b = asin(clamp(d.y, -1.0, 1.0));'
    + 'gl_FragColor = texture2D(t, vec2(fract(a / 6.2831853 + 0.5), 0.5 - b / 3.14159265)); }';

  function setup() {
    gl = canvas.getContext('webgl', { antialias: false });
    if (!gl) return false;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    gl.uniforms = {};
    for (const name of ['yaw', 'pitch', 'k', 'aspect']) gl.uniforms[name] = gl.getUniformLocation(program, name);
    return true;
  }

  function draw() {
    queued = false;
    if (!ready || box.hidden) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.uniform1f(gl.uniforms.yaw, yaw);
    gl.uniform1f(gl.uniforms.pitch, pitch);
    gl.uniform1f(gl.uniforms.k, Math.tan(fov * Math.PI / 360));
    gl.uniform1f(gl.uniforms.aspect, w / h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };

  function open(button) {
    opener = button;
    wanted = button.dataset.pano;
    title.textContent = button.dataset.name;
    note.textContent = 'Loading…';
    box.hidden = false;
    document.body.style.overflow = 'hidden';
    box.querySelector('.pano-close').focus();
    ready = false; yaw = 0; pitch = 0; fov = 80;
    if (!gl && !setup()) { note.textContent = 'This browser cannot show the 360° view.'; return; }
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const image = new Image();
    const asked = wanted;
    image.onload = () => {
      if (asked !== wanted || box.hidden) return;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      ready = true;
      note.textContent = HINT;
      redraw();
    };
    image.onerror = () => { note.textContent = 'That view could not be loaded.'; };
    image.src = asked;
  }

  function close() {
    box.hidden = true;
    wanted = '';
    document.body.style.overflow = '';
    if (opener) opener.focus();
  }

  const turn = (dx, dy) => {
    const step = fov * Math.PI / 180 / Math.max(1, canvas.clientHeight);
    yaw -= dx * step;
    pitch = Math.max(-1.5, Math.min(1.5, pitch + dy * step));
    redraw();
  };
  const zoom = by => { fov = Math.max(35, Math.min(105, fov + by)); redraw(); };

  grid.addEventListener('click', event => {
    const button = event.target.closest('[data-pano]');
    if (button) open(button);
  });
  box.querySelector('.pano-close').addEventListener('click', close);
  canvas.addEventListener('pointerdown', e => { fingers.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); spread = 0; });
  canvas.addEventListener('pointermove', e => {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 1) { turn(e.clientX - last[0], e.clientY - last[1]); return; }
    const [a, b] = [...fingers.values()];
    const now = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (spread) zoom((spread - now) * 0.15);
    spread = now;
  });
  for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, e => { fingers.delete(e.pointerId); spread = 0; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.sign(e.deltaY) * 5); }, { passive: false });
  document.addEventListener('keydown', e => {
    if (box.hidden) return;
    const moves = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] };
    if (e.key === 'Escape') close();
    else if (moves[e.key]) { e.preventDefault(); turn(...moves[e.key]); }
    else if (e.key === '+' || e.key === '=') zoom(-5);
    else if (e.key === '-') zoom(5);
  });
  window.addEventListener('resize', redraw);

  // a link ending #360=name opens that view straight away
  const asked = /^#360=([a-z_]+)$/.exec(location.hash);
  if (asked) {
    const button = grid.querySelector(`[data-key="${asked[1]}"]`);
    if (button) open(button);
  }
})();
