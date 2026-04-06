import { useState, useRef } from "react";
import Sidebar from "./components/Sidebar";
import ChatView from "./components/ChatView";
import BoardPanel from "./components/BoardPanel";
import CircuitPanel from "./components/CircuitPanel";
import CadPanel from "./components/CadPanel";
import { CadViewerHandle } from "./components/CadViewer";
import { CadSceneContext } from "./components/CadSceneContext";
import ManufacturingOrchestrator from "./components/ManufacturingOrchestrator";
import SourcingPanel from "./components/SourcingPanel";
import PortPanel from "./components/PortPanel";
import SettingsPanel from "./components/SettingsPanel";
import FpgaBuildPanel from "./components/FpgaBuildPanel";
import PrintPanel from "./components/PrintPanel";
import CncPanel from "./components/CncPanel";
import SpecsPanel from "./components/SpecsPanel";
import PcbPanel from "./components/PcbPanel";
import "./styles/global.css";

type View = "chat" | "circuits" | "specs" | "cad" | "pcb" | "sourcing" | "boards" | "fpga" | "ports" | "print" | "cnc" | "settings";

export default function App() {
  const [activeView, setActiveView] = useState<View>("chat");
  const cadSceneRef = useRef<CadViewerHandle | null>(null);

  return (
    <CadSceneContext.Provider value={cadSceneRef}>
      <div className="app">
        <Sidebar activeView={activeView} onNavigate={setActiveView} />
        <main className="main-content">
          <div className="tab-pane" style={{ display: activeView === "chat" ? "flex" : "none" }}><ChatView /></div>
          <div className="tab-pane" style={{ display: activeView === "circuits" ? "flex" : "none" }}><CircuitPanel /></div>
          <div className="tab-pane" style={{ display: activeView === "specs" ? "flex" : "none" }}><SpecsPanel /></div>
          <div className="tab-pane" style={{ display: activeView === "cad" ? "flex" : "none" }}><CadPanel externalSceneRef={cadSceneRef} /></div>
          <div className="tab-pane" style={{ display: activeView === "pcb" ? "flex" : "none" }}><PcbPanel /></div>
          <div className="tab-pane" style={{ display: activeView === "sourcing" ? "flex" : "none" }}><SourcingPanel /></div>
          <div className="tab-pane" style={{ display: activeView === "boards" ? "flex" : "none" }}><BoardPanel /></div>
          <div className="tab-pane" style={{ display: activeView === "fpga" ? "flex" : "none" }}><FpgaBuildPanel /></div>
          <div className="tab-pane" style={{ display: activeView === "print" ? "flex" : "none" }}><PrintPanel /></div>
          <div className="tab-pane" style={{ display: activeView === "cnc" ? "flex" : "none" }}><CncPanel /></div>
          <div className="tab-pane" style={{ display: activeView === "ports" ? "flex" : "none" }}><PortPanel /></div>
          <div className="tab-pane" style={{ display: activeView === "settings" ? "flex" : "none" }}><SettingsPanel /></div>
        </main>
        <ManufacturingOrchestrator />
      </div>
    </CadSceneContext.Provider>
  );
}
