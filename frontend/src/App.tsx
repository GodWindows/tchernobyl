import { useState } from "react";
import { AppBar, Dock } from "./components/Chrome";
import { CoreMap, type Selection } from "./components/CoreMap";
import { Alarms, Hero, Journal, KeyFigures, Pumps, Reactivity, Thermal, Timeline, Turbine } from "./components/Panels";
import { RodControls } from "./components/RodControls";
import { Trends } from "./components/Trends";

export function App() {
  const [selection, setSelection] = useState<Selection>({ kind: "group", group: "RR" });
  return (
    <>
      <AppBar />
      <main className="page">
        <Hero />
        <div className="layout">
          <div className="col-main">
            <KeyFigures />
            <div className="pair">
              <CoreMap selection={selection} onSelect={setSelection} />
              <RodControls selection={selection} onSelect={setSelection} />
            </div>
            <Trends />
          </div>
          <aside className="col-side">
            <Alarms />
            <Reactivity />
            <Thermal />
            <Turbine />
            <Pumps />
            <Timeline />
            <Journal />
          </aside>
        </div>
      </main>
      <Dock />
    </>
  );
}
