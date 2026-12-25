// Prototype for the canvas itself: the note on a frame whose page was removed, zoomed in and out. "New" is the style in
// client/canvas.css (the dials try other sizes); "Old (bug)" keeps the text one size on screen, so it spills out of a
// small frame. Open with ?zoom=20&look=old to start at a given view. Not part of the published package.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DialRoot, useDialKit } from 'dialkit';
import 'dialkit/styles.css';

const FRAMES = [
  { name: 'Laptop', x: 0, y: 0, width: 1440, height: 900 },
  { name: 'Phone', x: 1600, y: 0, width: 393, height: 852 },
  { name: 'Tablet', x: 2153, y: 0, width: 820, height: 1180 },
  { name: 'Smallest', x: 0, y: 1060, width: 160, height: 160 },
  { name: 'Wide strip', x: 700, y: 1060, width: 1120, height: 200 },
];
const WORLD = { width: 2973, height: 1260 };
const MIN = .02, MAX = 4;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const query = new URLSearchParams(location.search);

function fit() {
  const scale = clamp(Math.min((innerWidth - 80) / WORLD.width, (innerHeight - 160) / WORLD.height), MIN, MAX);
  return { scale, x: (innerWidth - WORLD.width * scale) / 2, y: (innerHeight - WORLD.height * scale) / 2 };
}
// Zooms to `scale`, keeping the point at (cx, cy) on screen where it is.
function zoomAt(camera, scale, cx = innerWidth / 2, cy = innerHeight / 2) {
  const next = clamp(scale, MIN, MAX), ratio = next / camera.scale;
  return { scale: next, x: cx - (cx - camera.x) * ratio, y: cy - (cy - camera.y) * ratio };
}

function App() {
  const dials = useDialKit('Removed frame note', { titleSize: [5, 2, 10, .1], hintSize: [4.3, 2, 10, .1] });
  const [look, setLook] = useState(query.get('look') === 'old' ? 'old' : 'new');
  const [camera, setCamera] = useState(() => (query.has('zoom') ? zoomAt(fit(), Number(query.get('zoom')) / 100) : fit()));
  const stage = useRef(null), drag = useRef(null);

  useEffect(() => {
    const wheel = event => {
      event.preventDefault();
      setCamera(c => (event.ctrlKey || event.metaKey
        ? zoomAt(c, c.scale * Math.exp(-event.deltaY * .01), event.clientX, event.clientY)
        : { ...c, x: c.x - event.deltaX, y: c.y - event.deltaY }));
    };
    const element = stage.current;
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);

  return (
    <>
      {look === 'new' && <style>{`.stage .screen-missing-title { font-size: ${dials.titleSize}cqmin; } .stage .screen-missing .screen-missing-hint { font-size: ${dials.hintSize}cqmin; }`}</style>}
      <div className="stage" data-look={look} ref={stage}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX - camera.x, y: e.clientY - camera.y }; }}
        onPointerMove={e => { const from = drag.current; if (from) setCamera(c => ({ ...c, x: e.clientX - from.x, y: e.clientY - from.y })); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <div className="stage-world" style={{ transform: `translate(${camera.x}px,${camera.y}px) scale(${camera.scale})` }}>
          {FRAMES.map(frame => (
            <section key={frame.name} className="screen" data-missing="" style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height, '--screen-outline': `${1 / camera.scale}px` }}>
              <span className="screen-title" style={{ transform: `scale(${1 / camera.scale})`, transformOrigin: 'left bottom' }}>{frame.name}</span>
              <div className="screen-missing">
                <p className="screen-missing-title">This frame was removed from the project</p>
                <p className="screen-missing-hint">Its place is kept in case the page comes back.</p>
              </div>
            </section>
          ))}
        </div>
      </div>
      <div className="bar">
        <button type="button" aria-pressed={look === 'new'} onClick={() => setLook('new')}>New</button>
        <button type="button" aria-pressed={look === 'old'} onClick={() => setLook('old')}>Old (bug)</button>
        <hr />
        <button type="button" aria-label="Zoom out" onClick={() => setCamera(c => zoomAt(c, c.scale / 1.25))}>−</button>
        <input type="range" aria-label="Zoom" min={Math.log(MIN)} max={Math.log(MAX)} step="0.01" value={Math.log(camera.scale)} onChange={e => { const scale = Math.exp(Number(e.target.value)); setCamera(c => zoomAt(c, scale)); }} />
        <button type="button" aria-label="Zoom in" onClick={() => setCamera(c => zoomAt(c, c.scale * 1.25))}>+</button>
        <output>{Math.round(camera.scale * 100)}%</output>
        <button type="button" onClick={() => setCamera(fit())}>Fit</button>
      </div>
      <DialRoot position="top-right" />
    </>
  );
}

createRoot(document.body.appendChild(document.createElement('div'))).render(<App />);
