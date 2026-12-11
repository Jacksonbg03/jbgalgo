import { useEffect, useRef, useState } from "react";
import { RotateCcwIcon } from "lucide-react";

// [r, g, b, a] (0-255) or a CSS colour string -> CSS colour; null means "don't paint"
const css = (c) => (Array.isArray(c) ? `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${(c[3] ?? 255) / 255})` : c || null);

function paint(ctx, s) {
  const fill = css(s.fill);
  const stroke = css(s.stroke);
  const finish = () => {
    if (fill) ctx.fill();
    if (stroke) ctx.stroke();
  };
  ctx.fillStyle = fill || "transparent";
  ctx.strokeStyle = stroke || "transparent";
  ctx.lineWidth = 1;
  ctx.beginPath();
  switch (s.type) {
    case "circle":
    case "ellipse":
      ctx.ellipse(s.x, s.y, Math.abs(s.w) / 2, Math.abs(s.h ?? s.w) / 2, 0, 0, Math.PI * 2);
      return finish();
    case "arc":
      ctx.ellipse(s.x, s.y, Math.abs(s.w) / 2, Math.abs(s.h) / 2, 0, 0, Math.PI * 2);
      return finish();
    case "rect":
    case "square":
      ctx.rect(s.x, s.y, s.w, s.h);
      return finish();
    case "triangle":
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x2, s.y2);
      ctx.lineTo(s.x3, s.y3);
      ctx.closePath();
      return finish();
    case "line":
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x2, s.y2);
      if (stroke) ctx.stroke();
      return;
    case "point":
      ctx.fillStyle = stroke || "#000";
      ctx.fillRect(s.x, s.y, 1, 1);
      return;
    case "text":
      ctx.font = `${s.size || 12}px sans-serif`;
      ctx.textBaseline = "alphabetic";
      if (fill) ctx.fillText(s.text, s.x, s.y);
      return;
    default:
  }
}

/**
 * Plays the recorded reference sketch: what the student's sketch should look like.
 * It replays the recording frame by frame (the reference code itself is never sent to the browser).
 */
function TargetAnimation({ demo }) {
  const canvasRef = useRef(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !demo?.frames?.length) return undefined;
    const ctx = canvas.getContext("2d");
    let frame = 0;
    let last = 0;
    let raf;
    const step = (time) => {
      // 60 fps like p5, whatever the screen's refresh rate
      if (time - last >= 1000 / (demo.fps || 60)) {
        last = time;
        const f = demo.frames[frame];
        // frames that do not call background() draw on top of the previous one, as in p5
        if (f.bg) {
          ctx.fillStyle = css(f.bg);
          ctx.clearRect(0, 0, demo.width, demo.height);
          ctx.fillRect(0, 0, demo.width, demo.height);
        }
        f.shapes.forEach((s) => paint(ctx, s));
        frame += 1;
        if (frame >= demo.frames.length) {
          // short pause, then play again from the start
          frame = 0;
          last = time + 1000;
          ctx.clearRect(0, 0, demo.width, demo.height);
        }
      }
      raf = requestAnimationFrame(step);
    };
    ctx.clearRect(0, 0, demo.width, demo.height);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [demo, run]);

  if (!demo?.frames?.length) return null;

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-base-content/60">Target</h2>
        <button onClick={() => setRun((r) => r + 1)} className="btn btn-xs btn-ghost gap-1">
          <RotateCcwIcon className="size-3" /> Replay
        </button>
      </div>
      <div className="rounded-lg bg-base-300 border border-base-300 p-2 flex justify-center">
        <canvas
          ref={canvasRef}
          width={demo.width}
          height={demo.height}
          className="max-w-full h-auto rounded"
          aria-label="Animation your sketch should make"
        />
      </div>
      <p className="text-xs text-base-content/60">
        Make your sketch do this. Colours and sizes can differ a little; the checks look at how things move and react.
      </p>
    </section>
  );
}

export default TargetAnimation;
