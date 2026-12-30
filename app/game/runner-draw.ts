import { formatRate, laneCount } from "./lanes";
import { clockAt, type RunnerCourse } from "./runner-course";

type Scene = {
  course: RunnerCourse;
  // The runner's place across the road in lanes, fractional while moving.
  position: number;
  // Steps run so far, fractional; negative during the countdown.
  progress: number;
  stride: number;
};

// How far up the road the player sees, in steps.
const sight = 3.2;
const horizon = 0.14;
const ground = 0.84;

function laneColor(gain: number, alpha: number) {
  const strength = Math.min(1, Math.abs(gain) / 0.6);

  // Under a twentieth of a point the theme stood still.
  if (Math.abs(gain) < 0.05) return `rgba(120, 128, 150, ${0.22 * alpha})`;

  return gain > 0
    ? `rgba(240, 62, 54, ${(0.25 + strength * 0.6) * alpha})`
    : `rgba(52, 112, 235, ${(0.22 + strength * 0.5) * alpha})`;
}

export function drawRunner(canvas: HTMLCanvasElement, scene: Scene) {
  const context = canvas.getContext("2d");

  if (!context) return;

  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;

  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }

  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const { course, position, progress, stride } = scene;
  const roadWidth = Math.min(width * 0.94, 860);
  // 1 at the runner's feet, shrinking toward the horizon.
  const scaleAt = (ahead: number) => 1 / (1 + Math.max(ahead, -0.35) * 1.15);
  const yAt = (ahead: number) => height * (horizon + (ground - horizon) * scaleAt(ahead));
  const xAt = (lane: number, ahead: number) => width / 2 + (lane - laneCount / 2) * (roadWidth / laneCount) * scaleAt(ahead);
  const first = Math.max(0, Math.floor(progress - 0.35));
  const last = Math.min(course.steps - 1, Math.floor(progress + sight));

  context.textAlign = "center";
  context.textBaseline = "middle";

  for (let step = last; step >= first; step -= 1) {
    const near = Math.max(step - progress, -0.35);
    const far = Math.min(step + 1 - progress, sight);

    if (far <= near) continue;

    const fade = Math.min(1, Math.max(0.15, 1.15 - near / sight));

    course.lanes.forEach((lane, index) => {
      const gain = lane.gains[step];

      context.beginPath();
      context.moveTo(xAt(index, near), yAt(near));
      context.lineTo(xAt(index + 1, near), yAt(near));
      context.lineTo(xAt(index + 1, far), yAt(far));
      context.lineTo(xAt(index, far), yAt(far));
      context.closePath();
      context.fillStyle = laneColor(gain, fade);
      context.fill();
      context.strokeStyle = `rgba(255, 255, 255, ${0.12 * fade})`;
      context.stroke();

      const middle = step + 0.45 - progress;
      const laneWidth = (roadWidth / laneCount) * scaleAt(middle);

      // Far off, the numbers of narrow lanes run into each other.
      if (middle > 0.25 && middle < sight && laneWidth > 26) {
        context.fillStyle = `rgba(255, 255, 255, ${0.95 * fade})`;
        context.font = `800 ${Math.max(10, 30 * scaleAt(middle))}px sans-serif`;
        context.fillText(formatRate(gain).replace("%", ""), xAt(index + 0.5, middle), yAt(middle));
      }
    });

    // A gate every half hour, so the player always knows what time it is.
    const gate = step - progress;

    if (step % Math.round(30 / course.stepMinutes) === 0 && gate > 0 && gate < sight) {
      context.strokeStyle = `rgba(255, 216, 77, ${0.9 * fade})`;
      context.lineWidth = Math.max(1, 4 * scaleAt(gate));
      context.beginPath();
      context.moveTo(xAt(0, gate), yAt(gate));
      context.lineTo(xAt(laneCount, gate), yAt(gate));
      context.stroke();
      context.lineWidth = 1;
      context.fillStyle = `rgba(255, 216, 77, ${fade})`;
      context.font = `800 ${Math.max(10, 20 * scaleAt(gate))}px sans-serif`;
      context.fillText(clockAt(course, step), width / 2, yAt(gate) - 12 * scaleAt(gate));
    }
  }

  drawFigure(context, xAt(position + 0.5, 0), yAt(0), Math.min(1, roadWidth / 560), stride);
}

function drawFigure(context: CanvasRenderingContext2D, x: number, y: number, size: number, stride: number) {
  const swing = Math.sin(stride) * 13;
  const bob = Math.abs(Math.cos(stride)) * 4;

  context.save();
  context.translate(x, y - bob);
  context.scale(size, size);
  context.fillStyle = "rgba(0, 0, 0, 0.45)";
  context.beginPath();
  context.ellipse(0, bob + 2, 24, 7, 0, 0, Math.PI * 2);
  context.fill();
  context.lineCap = "round";
  context.lineWidth = 8;
  context.strokeStyle = "#f5f6fa";
  context.beginPath();
  // Legs, then arms, swinging against each other.
  context.moveTo(-5, -26);
  context.lineTo(-7, -swing * 0.5 - 6);
  context.moveTo(5, -26);
  context.lineTo(7, swing * 0.5 - 6);
  context.moveTo(-12, -50);
  context.lineTo(-20, -34 + swing * 0.6);
  context.moveTo(12, -50);
  context.lineTo(20, -34 - swing * 0.6);
  context.stroke();
  context.fillStyle = "#ffd84d";
  context.beginPath();
  context.roundRect(-13, -58, 26, 34, 8);
  context.fill();
  context.fillStyle = "#f5f6fa";
  context.beginPath();
  context.arc(0, -70, 11, 0, Math.PI * 2);
  context.fill();
  context.restore();
}
