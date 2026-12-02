"use client";

import dynamic from "next/dynamic";

// The dashboard is fully interactive (canvas background, per-tab lazy loads), so it renders in the browser only.
const App = dynamic(() => import("../src/App"), { ssr: false });

export default function Page() {
  return <App />;
}
