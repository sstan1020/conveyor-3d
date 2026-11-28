// Joins the two halves: on every screen frame, move the simulation, then draw it.
import { createWorld, stepWorld } from './sim.js';
import { createView } from './view.js';

const world = createWorld();

// run the first 36 s before showing anything, so a visitor does not meet an empty line
for (let i = 0; i < 36 * 60; i++) stepWorld(world, 1 / 60);

const view = createView(document.getElementById('scene'), world);
const readout = document.getElementById('readout');
window.simWorld = world;    // lets a test look at the numbers
window.simView = view;

let lastTime = null;

function frame(now) {
  // dt = seconds since the last frame, at most 0.1 so a hidden tab causes no jump
  const dt = lastTime === null ? 0 : Math.min((now - lastTime) / 1000, 0.1);
  lastTime = now;

  stepWorld(world, dt);
  view.draw(world);
  showNumbers();
  requestAnimationFrame(frame);
}

function showNumbers() {
  const stopper = world.conveyors[0].stopper;
  const seconds = Math.ceil(stopper.timeLeft);
  const text = stopper.closed ? `挡板：挡住，${seconds} 秒后放行` : `挡板：放行，${seconds} 秒后挡住`;
  const line = `线上箱子：${world.boxes.length} 个 · ${text}`;
  if (readout.textContent !== line) readout.textContent = line;
}

requestAnimationFrame(frame);
