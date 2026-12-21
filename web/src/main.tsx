import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const statusText = {
  checking: "Checking connection",
  ready: "API and database connected",
  unavailable: "Service unavailable",
};

function App() {
  const [status, setStatus] = useState<keyof typeof statusText>("checking");
  const [check, setCheck] = useState(0);

  useEffect(() => {
    const cancel = new AbortController();
    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(5000)]);
    const origin = import.meta.env.VITE_API_ORIGIN || "";
    fetch(`${origin}/api/health/ready`, { signal, cache: "no-store" })
      .then(async (response) => {
        const result = response.ok ? await response.json() : null;
        if (!cancel.signal.aborted) {
          setStatus(result?.status === "ready" ? "ready" : "unavailable");
        }
      })
      .catch(() => {
        if (!cancel.signal.aborted) setStatus("unavailable");
      });
    return () => cancel.abort();
  }, [check]);

  return (
    <>
      <header><div className="wrap masthead">
        <img src="/icon-192.png" alt="" width={36} height={36} />
        <span>Optical Operations</span>
      </div></header>
      <main className="wrap">
        <p className="context">Iloilo clinic system</p>
        <h1>Application setup</h1>
        <section aria-labelledby="connection-title">
          <h2 id="connection-title">Service connection</h2>
          <p role="status" className={`status ${status}`}>{statusText[status]}</p>
          {status === "unavailable" && (
            <button onClick={() => { setStatus("checking"); setCheck(check + 1); }}>
              Retry connection
            </button>
          )}
        </section>
      </main>
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Application root is missing.");
createRoot(root).render(<StrictMode><App /></StrictMode>);
