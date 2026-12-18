// Start screen: pick a tool. The two tools are separate workflows that share the
// backend processing modules (processing / svg / frameDetect / rectify / worker).

export type Tool = "glass" | "frame" | "frames" | "howto" | "joints" | "tests" | "artrace" | "framedraw" | "qrgen";

export function StartScreen({ onPick }: { onPick: (t: Tool) => void }) {
  return (
    <div className="start-screen">
      <button className="start-card" onClick={() => onPick("glass")}>
        <span className="start-emoji" aria-hidden>🪟</span>
        <strong>Stained Glass Processor</strong>
        <small>
          Turn a line drawing into clean, cut-ready glass-piece cells or line art,
          as a PNG for a cutting machine.
        </small>
      </button>
      <button className="start-card" onClick={() => onPick("frame")}>
        <span className="start-emoji" aria-hidden>🖼️</span>
        <strong>SketchFrame → SVG</strong>
        <small>
          Photograph a drawing inside a printed SketchFrame; the frame is detected,
          the interior cut out, and exported as a true-millimeter CNC SVG.
        </small>
      </button>
      <button className="start-card" onClick={() => onPick("howto")}>
        <span className="start-emoji" aria-hidden>📖</span>
        <strong>How SketchFrame Works</strong>
        <small>
          The five steps, start to finish, shown with a real photo and the real
          output at each stage.
        </small>
      </button>
      <button className="start-card" onClick={() => onPick("frames")}>
        <span className="start-emoji" aria-hidden>🖨️</span>
        <strong>Printable SketchFrames</strong>
        <small>
          Blank frames to print at true size — draw inside the opening, or cut it
          out and use the sheet as a frame.
        </small>
      </button>
      <button className="start-card" onClick={() => onPick("joints")}>
        <span className="start-emoji" aria-hidden>🪚</span>
        <strong>Finger Joints</strong>
        <small>
          Generate complementary finger-joint profiles for a CNC router, with
          corner relief for a round bit.
        </small>
      </button>
      <button className="start-card" onClick={() => onPick("artrace")}>
        <span className="start-emoji" aria-hidden>📐</span>
        <strong>AR Trace</strong>
        <small>
          Load a reference image, point your camera at paper on the table, and
          trace it with the image overlaid on the live camera view.
        </small>
      </button>
      <button className="start-card" onClick={() => onPick("framedraw")}>
        <span className="start-emoji" aria-hidden>🎯</span>
        <strong>Frame Draw</strong>
        <small>
          Place a printed SketchFrame on the table, load an image, lock it in,
          and trace freehand — the frame keeps the image glued in place as you
          move the phone.
        </small>
      </button>
      <button className="start-card" onClick={() => onPick("qrgen")}>
        <span className="start-emoji" aria-hidden>🔳</span>
        <strong>QR Code Generator</strong>
        <small>
          Free, offline QR codes with a few dot styles and custom colors — no
          account, no tracking, no paywalled "high-res" export.
        </small>
      </button>
      {/* Its own page, not a React tool: plain TypeScript and Three.js. */}
      <a className="start-card" href="./spinner/">
        <span className="start-emoji" aria-hidden>🌀</span>
        <strong>Spinner Designer</strong>
        <small>
          Shape a twisting ribbon in 3D, lay a spine of rhomboids up its axis,
          and download the design as millimetre-true facets for cutting.
        </small>
      </a>
      <button className="start-card" onClick={() => onPick("tests")}>
        <span className="start-emoji" aria-hidden>🧪</span>
        <strong>Test Fixtures</strong>
        <small>
          Browse the sample images the automated test suite checks the line
          tracer against, with live pass/fail results.
        </small>
      </button>
    </div>
  );
}
