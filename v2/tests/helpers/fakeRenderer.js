// Brings up the real 3D view (scene building, models, effects, portraits)
// against a renderer that only records what it was asked to draw — everything
// except the WebGL calls themselves runs exactly as shipped.
export function attachFakeRenderer(Game) {
  const log = { frames: [], portraits: 0, statics: 0 };
  Game.GL.create = () => ({
    resize() {},
    setStatic() { log.statics++; },
    render(frame, drawer) { log.frames.push(frame); log.drawer = drawer; },
    portrait() { log.portraits++; }
  });
  if (!Game.View.init()) throw new Error('view did not start');
  return log;
}
