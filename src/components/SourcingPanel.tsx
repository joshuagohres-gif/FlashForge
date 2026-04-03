import { useEffect, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import InventoryPanel from "./InventoryPanel";

type SourcingView = "sourcing" | "inventory";

interface SupplierListing {
  supplier: string;
  url: string;
  price_usd: number | null;
  in_stock: boolean;
  part_number: string | null;
}

interface ComponentSource {
  component_id: string;
  component_name: string;
  category: string;
  suppliers: SupplierListing[];
}

interface PlacedModule {
  instanceId: string;
  module: { id: string; name: string };
}

interface BoardInfo {
  id: string;
  name: string;
}

interface ProjectSpec {
  board: string | null;
  modules: { type: string; name?: string; connections: Record<string, string> }[];
}

export default function SourcingPanel() {
  const [activeView, setActiveView] = useState<SourcingView>("sourcing");
  const [sources, setSources] = useState<ComponentSource[]>([]);
  const [loading, setLoading] = useState(false);
  const [sortBy, setSortBy] = useState<"name" | "price">("name");

  const loadFromCircuit = useCallback(async () => {
    setLoading(true);
    try {
      // Read the spec file to get components
      const workDir = await invoke<string>("get_working_dir");
      const spec = await invoke<ProjectSpec | null>("read_project_spec", { directory: workDir });

      const ids: string[] = [];

      // Add board
      if (spec?.board) ids.push(spec.board);

      // Add modules from spec
      if (spec?.modules) {
        for (const m of spec.modules) {
          if (!ids.includes(m.type)) ids.push(m.type);
        }
      }

      // Also get all modules from the module list to match any in the circuit
      const allModules = await invoke<{ id: string }[]>("list_modules");
      // If no spec, try getting detected board
      if (ids.length === 0) {
        const detected = await invoke<{ board: BoardInfo | null }[]>("detect_board");
        const det = detected.find((d) => d.board);
        if (det?.board) ids.push(det.board.id);
      }

      if (ids.length === 0) {
        setSources([]);
        setLoading(false);
        return;
      }

      const result = await invoke<ComponentSource[]>("source_components", {
        componentIds: ids,
      });
      setSources(result);
    } catch (err) {
      console.error("Sourcing error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFromCircuit();
  }, [loadFromCircuit]);

  const totalMin = sources.reduce((sum, s) => {
    const cheapest = s.suppliers
      .filter((sup) => sup.price_usd != null)
      .sort((a, b) => (a.price_usd || 999) - (b.price_usd || 999))[0];
    return sum + (cheapest?.price_usd || 0);
  }, 0);

  const sorted = [...sources].sort((a, b) => {
    if (sortBy === "price") {
      const pa = Math.min(...a.suppliers.filter((s) => s.price_usd).map((s) => s.price_usd!), 999);
      const pb = Math.min(...b.suppliers.filter((s) => s.price_usd).map((s) => s.price_usd!), 999);
      return pa - pb;
    }
    return a.component_name.localeCompare(b.component_name);
  });

  return (
    <div className="sourcing-container">
      {/* Sub-tab bar */}
      <div className="sourcing-subtabs">
        <button
          className={`sourcing-subtab ${activeView === "sourcing" ? "active" : ""}`}
          onClick={() => setActiveView("sourcing")}
        >
          Sourcing
        </button>
        <button
          className={`sourcing-subtab ${activeView === "inventory" ? "active" : ""}`}
          onClick={() => setActiveView("inventory")}
        >
          My Inventory
        </button>
      </div>

      {/* Sourcing view */}
      {activeView === "sourcing" && (
        <div className="sourcing-panel">
          <div className="sourcing-header">
            <div className="sourcing-header-left">
              <h2>Component Sourcing</h2>
              {sources.length > 0 && (
                <span className="sourcing-summary">
                  {sources.length} components — est. from ${totalMin.toFixed(2)}
                </span>
              )}
            </div>
            <div className="sourcing-header-right">
              <select
                className="board-override-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "name" | "price")}
              >
                <option value="name">Sort by Name</option>
                <option value="price">Sort by Price</option>
              </select>
              <button className="btn btn-sm btn-primary" onClick={loadFromCircuit} disabled={loading}>
                {loading ? "Loading..." : "Refresh"}
              </button>
            </div>
          </div>

          {sources.length === 0 && !loading && (
            <div className="board-empty">
              <p>No components to source.</p>
              <p className="hint">
                Build a circuit in the Circuit Designer or ask Claude to generate firmware.
                Components from your project will appear here with supplier links and pricing.
              </p>
            </div>
          )}

          <div className="sourcing-list">
            {sorted.map((comp) => {
              const cheapest = comp.suppliers
                .filter((s) => s.price_usd != null)
                .sort((a, b) => (a.price_usd || 999) - (b.price_usd || 999))[0];
              return (
                <div key={comp.component_id} className="sourcing-card">
                  <div className="sourcing-card-header">
                    <div>
                      <div className="sourcing-name">{comp.component_name}</div>
                      <div className="sourcing-category">{comp.category}</div>
                    </div>
                    {cheapest && (
                      <div className="sourcing-best-price">
                        from ${cheapest.price_usd?.toFixed(2)}
                      </div>
                    )}
                  </div>
                  <div className="sourcing-suppliers">
                    {comp.suppliers.map((sup, i) => (
                      <a
                        key={i}
                        className="supplier-link"
                        href={sup.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          e.preventDefault();
                          window.open(sup.url, "_blank");
                        }}
                      >
                        <span className="supplier-name">{sup.supplier}</span>
                        {sup.price_usd != null && (
                          <span className="supplier-price">${sup.price_usd.toFixed(2)}</span>
                        )}
                        {sup.part_number && (
                          <span className="supplier-part">{sup.part_number}</span>
                        )}
                        <span className="supplier-arrow">-&gt;</span>
                      </a>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Inventory view */}
      {activeView === "inventory" && <InventoryPanel />}
    </div>
  );
}
