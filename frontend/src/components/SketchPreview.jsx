import { useEffect, useRef, useState } from "react";
import { Loader2Icon, MonitorPlayIcon, TriangleAlertIcon } from "lucide-react";
import p5Url from "p5/lib/p5.min.js?url";

// p5.js comes from our own site and is put inside the preview page itself: a sandboxed iframe has no origin,
// so loading the file by URL from inside it can be refused, and other sites may be blocked on school networks.
let p5Source = null;
const loadP5 = () =>
  (p5Source ||= fetch(p5Url).then((r) => {
    if (!r.ok) throw new Error(`p5.js could not be loaded (HTTP ${r.status})`);
    return r.text();
  }));

const escapeScript = (js) => js.replace(/<\/script/gi, "<\\/script");

function buildPage(p5, code, runId) {
  const head = `<!doctype html>
<html><head><meta charset="utf-8">
<style>
  html, body { margin: 0; height: 100%; background: #1d1d1d; overflow: hidden; }
  body { display: flex; align-items: center; justify-content: center; }
  canvas { width: auto !important; height: auto !important; max-width: 100vw; max-height: 100vh; }
</style>
<script>
  window.addEventListener("error", (e) => {
    parent.postMessage({ type: "jbg-p5-error", runId: ${runId}, message: e.message, line: e.lineno }, "*");
  });
</script>
<script>${escapeScript(p5)}</script>
</head><body>
<script>
`;
  // line numbers in errors count from the top of this page: remember where the student's code starts
  const firstLine = head.split("\n").length;
  return { html: `${head}${escapeScript(code)}\n</script>\n</body></html>`, firstLine };
}

/**
 * Runs the student's sketch with the real p5.js in a sandboxed iframe (scripts only: no access to the site,
 * the account or cookies). Restarts on every new runId (each Run), not on every keystroke.
 */
function SketchPreview({ code, runId }) {
  const [doc, setDoc] = useState(null); // { html, firstLine, runId }
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const codeRef = useRef(code);
  codeRef.current = code;

  useEffect(() => {
    if (!runId) {
      setDoc(null);
      return undefined;
    }
    let cancelled = false;
    setError(null);
    setLoading(true);
    loadP5()
      .then((p5) => !cancelled && setDoc({ ...buildPage(p5, codeRef.current, runId), runId }))
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [runId]);

  useEffect(() => {
    if (!doc) return undefined;
    const onMessage = (e) => {
      if (e.data?.type === "jbg-p5-error" && e.data.runId === doc.runId) {
        const line = e.data.line >= doc.firstLine ? ` (line ${e.data.line - doc.firstLine + 1})` : "";
        setError(`${e.data.message}${line}`);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [doc]);

  return (
    <div className="h-full flex flex-col bg-base-100">
      <div className="flex items-center gap-2 px-3 sm:px-4 py-2 bg-base-200 border-b border-base-300 min-h-11">
        <MonitorPlayIcon className="size-4" />
        <span className="font-semibold text-sm">Your sketch</span>
        {doc && <span className="text-xs text-base-content/50 hidden sm:inline">· click it to use the keyboard</span>}
      </div>
      <div className="relative flex-1 min-h-40 bg-[#1d1d1d]">
        {doc ? (
          <iframe
            key={doc.runId}
            title="Your sketch"
            srcDoc={doc.html}
            sandbox="allow-scripts"
            className="absolute inset-0 w-full h-full border-0"
          />
        ) : (
          <p className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-base-content/50 p-4 text-center">
            {loading ? (
              <>
                <Loader2Icon className="size-4 animate-spin" /> Starting your sketch...
              </>
            ) : (
              'Click "Run Code" to see your sketch here.'
            )}
          </p>
        )}
        {error && (
          <div className="absolute bottom-0 inset-x-0 flex items-start gap-2 bg-error/90 text-error-content text-sm p-2">
            <TriangleAlertIcon className="size-4 shrink-0 mt-0.5" />
            <span className="font-mono break-words">{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default SketchPreview;
