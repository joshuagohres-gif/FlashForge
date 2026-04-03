type View = "chat" | "circuits" | "specs" | "cad" | "pcb" | "sourcing" | "boards" | "fpga" | "ports" | "print" | "cnc" | "settings";

interface SidebarProps {
  activeView: View;
  onNavigate: (view: View) => void;
}

const navItems: { id: View; label: string; icon: string }[] = [
  { id: "chat", label: "Chat", icon: ">" },
  { id: "circuits", label: "Circuits", icon: "=" },
  { id: "specs", label: "Specs", icon: "S" },
  { id: "cad", label: "CAD", icon: "3D" },
  { id: "pcb", label: "PCB", icon: "Ω" },
  { id: "print", label: "Print", icon: "P" },
  { id: "cnc", label: "CNC", icon: "C" },
  { id: "sourcing", label: "Source", icon: "$" },
  { id: "boards", label: "Boards", icon: "#" },
  { id: "fpga", label: "FPGA", icon: "F" },
  { id: "ports", label: "Ports", icon: "~" },
  { id: "settings", label: "Settings", icon: "*" },
];

export default function Sidebar({ activeView, onNavigate }: SidebarProps) {
  return (
    <nav className="sidebar">
      <div className="sidebar-logo">
        <span className="logo-text">FF</span>
        <span className="logo-sub">FlashForge</span>
      </div>
      <div className="sidebar-nav">
        {navItems.map((item) => (
          <button
            key={item.id}
            className={`nav-item ${activeView === item.id ? "active" : ""}`}
            onClick={() => onNavigate(item.id)}
          >
            <span className="nav-icon">{item.icon}</span>
            <span className="nav-label">{item.label}</span>
          </button>
        ))}
      </div>
      <div className="sidebar-footer">
        <span className="version">v0.1.0</span>
      </div>
    </nav>
  );
}
