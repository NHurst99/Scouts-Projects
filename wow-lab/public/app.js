const canvas = document.querySelector('#c');
const ctx = canvas.getContext('2d', { alpha: true });

const statsEl = document.querySelector('#stats');
const btnSeed = document.querySelector('#btn-seed');
const btnClear = document.querySelector('#btn-clear');
const btnPause = document.querySelector('#btn-pause');
const btnMic = document.querySelector('#btn-mic');
const chkTrails = document.querySelector('#chk-trails');
const chkLabels = document.querySelector('#chk-labels');

let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  W = Math.floor(rect.width);
  H = Math.floor(rect.height);
  canvas.width = Math.floor(W * DPR);
  canvas.height = Math.floor(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function rand(a, b) { return a + Math.random() * (b - a); }
function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

// --- Simulation objects ---
const creatures = [];
const energy = [];

function makeEnergy(x, y, power=1) {
  energy.push({ x, y, power, life: 900 + Math.random()*600 });
}

function hueFromGenome(g) {
  // genome: 0..1
  return Math.floor(150 + g * 210) % 360;
}

function makeCreature(x, y, genome = Math.random()) {
  const hue = hueFromGenome(genome);
  creatures.push({
    x, y,
    vx: rand(-1, 1),
    vy: rand(-1, 1),
    r: rand(3.2, 6.5),
    genome,
    hue,
    energy: rand(0.6, 1.3),
    age: 0,
    hunger: rand(0.0, 0.3),
  });
}

function seed(n=42) {
  for (let i=0;i<n;i++) {
    makeCreature(rand(0,W), rand(0,H), Math.random());
  }
  for (let i=0;i<70;i++) makeEnergy(rand(0,W), rand(0,H), rand(0.4, 1.5));
}

// --- Mic energy injection ---
let audio = null;
let analyser = null;
let freq = null;
let micOn = false;

async function toggleMic() {
  if (micOn) {
    micOn = false;
    btnMic.textContent = 'Mic: Off';
    if (audio) {
      audio.close().catch(()=>{});
    }
    audio = null; analyser = null; freq = null;
    return;
  }
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const src = audio.createMediaStreamSource(stream);
    analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.85;
    src.connect(analyser);
    freq = new Uint8Array(analyser.frequencyBinCount);
    micOn = true;
    btnMic.textContent = 'Mic: On';
  } catch (e) {
    console.warn(e);
    btnMic.textContent = 'Mic: (blocked)';
    setTimeout(()=>btnMic.textContent='Mic: Off', 1500);
  }
}
btnMic.addEventListener('click', toggleMic);

// --- Input ---
let dragging = false;
let lastSpawn = 0;
function pointerPos(ev) {
  const rect = canvas.getBoundingClientRect();
  const x = (ev.clientX - rect.left);
  const y = (ev.clientY - rect.top);
  return { x: clamp(x, 0, W), y: clamp(y, 0, H) };
}
canvas.addEventListener('pointerdown', (ev) => {
  canvas.setPointerCapture(ev.pointerId);
  dragging = true;
  const {x,y} = pointerPos(ev);
  for (let i=0;i<6;i++) makeCreature(x+rand(-8,8), y+rand(-8,8), Math.random());
});
canvas.addEventListener('pointerup', () => dragging = false);
canvas.addEventListener('pointermove', (ev) => {
  if (!dragging) return;
  const now = performance.now();
  if (now - lastSpawn < 35) return;
  lastSpawn = now;
  const {x,y} = pointerPos(ev);
  makeCreature(x+rand(-4,4), y+rand(-4,4), Math.random());
});

// --- Controls ---
let paused = false;
btnPause.addEventListener('click', () => {
  paused = !paused;
  btnPause.textContent = paused ? 'Resume' : 'Pause';
});
btnSeed.addEventListener('click', () => seed(32));
btnClear.addEventListener('click', () => {
  creatures.length = 0;
  energy.length = 0;
});

seed(48);

// --- Core update ---
function step() {
  // energy drift + decay
  for (let i=energy.length-1;i>=0;i--) {
    const e = energy[i];
    e.life -= 1;
    if (e.life <= 0) energy.splice(i,1);
  }

  // mic: convert bass energy into new dots
  if (micOn && analyser && freq) {
    analyser.getByteFrequencyData(freq);
    // average first ~10 bins (bass-ish)
    let sum = 0;
    for (let i=0;i<10;i++) sum += freq[i];
    const bass = sum / (10*255);
    if (bass > 0.10 && Math.random() < bass*0.35) {
      makeEnergy(rand(0,W), rand(0,H), 0.6 + bass*2.2);
    }
  }

  // keep some baseline energy
  while (energy.length < 55) makeEnergy(rand(0,W), rand(0,H), rand(0.3, 1.2));

  // creatures: boids-like steering + energy seeking
  const neighRadius = 52;
  const avoidRadius = 16;

  for (let i=creatures.length-1;i>=0;i--) {
    const c = creatures[i];
    c.age += 1;
    c.hunger = clamp(c.hunger + 0.0015, 0, 1);
    c.energy = clamp(c.energy - 0.0009 - c.hunger*0.0005, 0, 2);

    // death
    if (c.energy <= 0 || c.age > 7000) {
      // drop a bit of energy back
      makeEnergy(c.x, c.y, rand(0.4, 1.2));
      creatures.splice(i,1);
      continue;
    }

    let ax = 0, ay = 0;

    // cohesion/alignment/separation
    let cx=0, cy=0, avx=0, avy=0, count=0;
    for (let j=0;j<creatures.length;j++) {
      if (i===j) continue;
      const o = creatures[j];
      const dx = o.x - c.x;
      const dy = o.y - c.y;
      const d2 = dx*dx + dy*dy;
      if (d2 < neighRadius*neighRadius) {
        count++;
        cx += o.x; cy += o.y;
        avx += o.vx; avy += o.vy;
        if (d2 < avoidRadius*avoidRadius) {
          ax -= dx * 0.015;
          ay -= dy * 0.015;
        }
      }
    }
    if (count > 0) {
      cx /= count; cy /= count;
      avx /= count; avy /= count;
      ax += (cx - c.x) * 0.0006;
      ay += (cy - c.y) * 0.0006;
      ax += (avx - c.vx) * 0.03;
      ay += (avy - c.vy) * 0.03;
    }

    // seek nearest energy (stronger when hungry)
    let best = null;
    let bestD2 = Infinity;
    for (let k=0;k<energy.length;k++) {
      const e = energy[k];
      const dx = e.x - c.x;
      const dy = e.y - c.y;
      const d2 = dx*dx + dy*dy;
      if (d2 < bestD2) { bestD2 = d2; best = e; }
    }
    if (best) {
      const d = Math.sqrt(bestD2) + 1e-6;
      ax += (best.x - c.x) / d * (0.05 + c.hunger*0.12);
      ay += (best.y - c.y) / d * (0.05 + c.hunger*0.12);

      // eat
      if (d < 10) {
        c.energy = clamp(c.energy + best.power*0.22, 0, 2);
        c.hunger = clamp(c.hunger - best.power*0.20, 0, 1);
        best.life -= 80;
        // reproduction chance
        if (c.energy > 1.4 && Math.random() < 0.008) {
          c.energy -= 0.35;
          const childGenome = clamp(c.genome + rand(-0.07, 0.07), 0, 1);
          makeCreature(c.x + rand(-8,8), c.y + rand(-8,8), childGenome);
        }
      }
    }

    // boundaries (soft)
    const margin = 34;
    if (c.x < margin) ax += (margin - c.x) * 0.002;
    if (c.y < margin) ay += (margin - c.y) * 0.002;
    if (c.x > W - margin) ax -= (c.x - (W - margin)) * 0.002;
    if (c.y > H - margin) ay -= (c.y - (H - margin)) * 0.002;

    // integrate
    c.vx = clamp(c.vx + ax, -3.2, 3.2);
    c.vy = clamp(c.vy + ay, -3.2, 3.2);

    // speed limit
    const sp = Math.sqrt(c.vx*c.vx + c.vy*c.vy) + 1e-6;
    const target = 1.1 + c.genome*0.9;
    c.vx = (c.vx / sp) * clamp(sp, 0.4, target);
    c.vy = (c.vy / sp) * clamp(sp, 0.4, target);

    c.x += c.vx;
    c.y += c.vy;
  }
}

function draw() {
  if (!chkTrails.checked) {
    ctx.clearRect(0,0,W,H);
  } else {
    ctx.fillStyle = 'rgba(10,14,22,0.18)';
    ctx.fillRect(0,0,W,H);
  }

  // energy dots
  for (const e of energy) {
    const a = clamp(e.power/2, 0.12, 0.65);
    ctx.beginPath();
    ctx.fillStyle = `rgba(124,247,194,${a})`;
    ctx.arc(e.x, e.y, 1.2 + e.power*1.4, 0, Math.PI*2);
    ctx.fill();
  }

  // creatures
  for (const c of creatures) {
    const a = clamp(0.25 + c.energy*0.45, 0.22, 0.92);
    ctx.beginPath();
    ctx.fillStyle = `hsla(${c.hue}, 95%, 70%, ${a})`;
    ctx.arc(c.x, c.y, c.r, 0, Math.PI*2);
    ctx.fill();

    // direction tick
    ctx.strokeStyle = `hsla(${c.hue}, 95%, 76%, ${a})`;
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(c.x + c.vx*4.0, c.y + c.vy*4.0);
    ctx.stroke();

    if (chkLabels.checked && c.age % 20 === 0) {
      ctx.fillStyle = 'rgba(230,240,255,0.75)';
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillText(`${c.hue}° e=${c.energy.toFixed(2)}`, c.x + 7, c.y - 7);
    }
  }

  // HUD
  statsEl.textContent = [
    `creatures: ${creatures.length}`,
    `energy dots: ${energy.length}`,
    `mic: ${micOn ? 'on' : 'off'}`,
    `fps-ish: ${fps.toFixed(0)}`,
  ].join('\n');
}

let last = performance.now();
let fps = 60;
function loop(t) {
  const dt = t - last;
  last = t;
  fps = fps*0.92 + (1000/Math.max(1,dt))*0.08;
  if (!paused) step();
  draw();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
