import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface InventoryItem {
  id: string;
  name: string;
  category: string;
  mpn: string;
  package: string;
  quantity: number;
  low_stock_threshold: number;
  notes: string;
  added_at: number;
}

export interface InventorySettings {
  use_inventory_only: boolean;
  inventory_note: string;
}

interface ProjectSpec {
  board?: string | null;
  modules?: { type: string; name?: string }[];
}

// ── Constants ─────────────────────────────────────────────────────────────────

const CATEGORIES = [
  "Microcontroller", "Sensor", "Capacitor", "Resistor", "Inductor",
  "Diode", "Transistor", "Connector", "Display", "Power", "Crystal/Oscillator",
  "Memory", "RF/Wireless", "Motor Driver", "Relay", "LED", "Mechanical", "Other",
];

const BLANK_FORM = (): Omit<InventoryItem, "id" | "added_at"> => ({
  name: "",
  category: "Other",
  mpn: "",
  package: "",
  quantity: 1,
  low_stock_threshold: 5,
  notes: "",
});

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function InventoryPanel() {
  const [items, setItems]           = useState<InventoryItem[]>([]);
  const [settings, setSettings]     = useState<InventorySettings>({ use_inventory_only: false, inventory_note: "" });
  const [search, setSearch]         = useState("");
  const [filterCat, setFilterCat]   = useState<string>("All");
  const [sortBy, setSortBy]         = useState<"name" | "qty" | "category">("name");
  const [showForm, setShowForm]     = useState(false);
  const [editId, setEditId]         = useState<string | null>(null);
  const [form, setForm]             = useState(BLANK_FORM());
  const [status, setStatus]         = useState<string | null>(null);
  const [importing, setImporting]   = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // ── Load ──────────────────────────────────────────────────────────────────

  useEffect(() => {
    invoke<InventoryItem[]>("load_inventory").then(setItems).catch(() => {});
    invoke<InventorySettings>("load_inventory_settings").then(setSettings).catch(() => {});
  }, []);

  // ── Persist ───────────────────────────────────────────────────────────────

  const persistItems = useCallback((next: InventoryItem[]) => {
    setItems(next);
    invoke("save_inventory", { items: next }).catch(() => {});
  }, []);

  const persistSettings = useCallback((next: InventorySettings) => {
    setSettings(next);
    invoke("save_inventory_settings", { settings: next }).catch(() => {});
  }, []);

  // ── Form helpers ──────────────────────────────────────────────────────────

  const openAdd = () => {
    setEditId(null);
    setForm(BLANK_FORM());
    setShowForm(true);
    setTimeout(() => nameInputRef.current?.focus(), 50);
  };

  const openEdit = (item: InventoryItem) => {
    setEditId(item.id);
    setForm({
      name: item.name, category: item.category, mpn: item.mpn,
      package: item.package, quantity: item.quantity,
      low_stock_threshold: item.low_stock_threshold, notes: item.notes,
    });
    setShowForm(true);
    setTimeout(() => nameInputRef.current?.focus(), 50);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    if (editId) {
      persistItems(items.map(i => i.id === editId ? { ...i, ...form } : i));
    } else {
      persistItems([...items, { ...form, id: makeId(), added_at: Date.now() }]);
    }
    setShowForm(false);
    flash(editId ? "Updated." : "Added to inventory.");
  };

  const handleDelete = (id: string) => {
    persistItems(items.filter(i => i.id !== id));
  };

  const handleQtyChange = (id: string, delta: number) => {
    persistItems(items.map(i =>
      i.id === id ? { ...i, quantity: Math.max(0, i.quantity + delta) } : i
    ));
  };

  const handleQtyInput = (id: string, val: string) => {
    const n = parseInt(val);
    if (isNaN(n) || n < 0) return;
    persistItems(items.map(i => i.id === id ? { ...i, quantity: n } : i));
  };

  // ── Import from current project ───────────────────────────────────────────

  const handleImport = async () => {
    setImporting(true);
    try {
      const workDir = await invoke<string>("get_working_dir");
      const spec = await invoke<ProjectSpec | null>("read_project_spec", { directory: workDir }).catch(() => null);
      const newItems: InventoryItem[] = [];
      const existingNames = new Set(items.map(i => i.name.toLowerCase()));

      if (spec?.board) {
        const bname = spec.board as string;
        if (!existingNames.has(bname.toLowerCase())) {
          newItems.push({ id: makeId(), name: bname, category: "Microcontroller", mpn: "", package: "", quantity: 1, low_stock_threshold: 1, notes: "Imported from project", added_at: Date.now() });
          existingNames.add(bname.toLowerCase());
        }
      }
      if (spec?.modules) {
        for (const m of spec.modules) {
          const n = m.name ?? m.type;
          if (!existingNames.has(n.toLowerCase())) {
            newItems.push({ id: makeId(), name: n, category: categoryFromType(m.type), mpn: "", package: "", quantity: 1, low_stock_threshold: 5, notes: "Imported from project", added_at: Date.now() });
            existingNames.add(n.toLowerCase());
          }
        }
      }

      if (newItems.length === 0) {
        flash("No new components to import.");
      } else {
        persistItems([...items, ...newItems]);
        flash(`Imported ${newItems.length} component${newItems.length > 1 ? "s" : ""}.`);
      }
    } catch {
      flash("Import failed — load a project first.");
    } finally {
      setImporting(false);
    }
  };

  // ── Filter + sort ─────────────────────────────────────────────────────────

  const visible = items
    .filter(i => {
      if (filterCat !== "All" && i.category !== filterCat) return false;
      if (search) {
        const q = search.toLowerCase();
        return i.name.toLowerCase().includes(q)
          || i.mpn.toLowerCase().includes(q)
          || i.package.toLowerCase().includes(q)
          || i.notes.toLowerCase().includes(q);
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === "qty")      return a.quantity - b.quantity;
      if (sortBy === "category") return a.category.localeCompare(b.category);
      return a.name.localeCompare(b.name);
    });

  const lowStockCount = items.filter(i => i.quantity <= i.low_stock_threshold && i.low_stock_threshold > 0).length;

  function flash(msg: string) {
    setStatus(msg);
    setTimeout(() => setStatus(null), 2500);
  }

  const categories = ["All", ...Array.from(new Set(items.map(i => i.category))).sort()];

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="inv-panel">

      {/* ── Top toolbar ───────────────────────────────────────────────── */}
      <div className="inv-toolbar">
        <input
          className="inv-search"
          placeholder="Search name, MPN, package…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />

        <select className="inv-select" value={filterCat} onChange={e => setFilterCat(e.target.value)}>
          {categories.map(c => <option key={c}>{c}</option>)}
        </select>

        <select className="inv-select" value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)}>
          <option value="name">Sort: Name</option>
          <option value="qty">Sort: Qty</option>
          <option value="category">Sort: Category</option>
        </select>

        <div className="inv-toolbar-sep" />

        <button className="btn btn-xs btn-secondary" onClick={handleImport} disabled={importing}>
          {importing ? "…" : "Import from Project"}
        </button>
        <button className="btn btn-xs btn-primary" onClick={openAdd}>
          + Add Component
        </button>
      </div>

      {/* ── Use-inventory-only banner ─────────────────────────────────── */}
      <div className={`inv-mode-bar ${settings.use_inventory_only ? "active" : ""}`}>
        <label className="inv-mode-toggle">
          <input
            type="checkbox"
            checked={settings.use_inventory_only}
            onChange={e => persistSettings({ ...settings, use_inventory_only: e.target.checked })}
          />
          <span className="inv-mode-label">Use Inventory Only</span>
          <span className="inv-mode-hint">
            {settings.use_inventory_only
              ? "AI design tools will only suggest components in your inventory"
              : "AI design tools can suggest any component"}
          </span>
        </label>
        {lowStockCount > 0 && (
          <span className="inv-low-badge">{lowStockCount} low stock</span>
        )}
        {status && <span className="inv-status">{status}</span>}
      </div>

      {/* ── Add/Edit form ─────────────────────────────────────────────── */}
      {showForm && (
        <form className="inv-form" onSubmit={handleFormSubmit}>
          <div className="inv-form-title">{editId ? "Edit Component" : "Add Component"}</div>
          <div className="inv-form-grid">
            <label className="inv-field">
              <span>Name *</span>
              <input ref={nameInputRef} className="inv-input" required value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
            </label>
            <label className="inv-field">
              <span>Category</span>
              <select className="inv-input" value={form.category}
                onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                {CATEGORIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label className="inv-field">
              <span>MPN</span>
              <input className="inv-input" value={form.mpn}
                onChange={e => setForm(f => ({ ...f, mpn: e.target.value }))}
                placeholder="e.g. STM32F103C8T6" />
            </label>
            <label className="inv-field">
              <span>Package</span>
              <input className="inv-input" value={form.package}
                onChange={e => setForm(f => ({ ...f, package: e.target.value }))}
                placeholder="e.g. 0402, SOT-23, DIP-8" />
            </label>
            <label className="inv-field">
              <span>Quantity</span>
              <input className="inv-input" type="number" min="0" value={form.quantity}
                onChange={e => setForm(f => ({ ...f, quantity: parseInt(e.target.value) || 0 }))} />
            </label>
            <label className="inv-field">
              <span>Low-stock alert</span>
              <input className="inv-input" type="number" min="0" value={form.low_stock_threshold}
                onChange={e => setForm(f => ({ ...f, low_stock_threshold: parseInt(e.target.value) || 0 }))} />
            </label>
            <label className="inv-field inv-field-wide">
              <span>Notes</span>
              <input className="inv-input" value={form.notes}
                onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                placeholder="Optional notes, supplier, location…" />
            </label>
          </div>
          <div className="inv-form-actions">
            <button type="submit" className="btn btn-sm btn-primary">
              {editId ? "Save Changes" : "Add to Inventory"}
            </button>
            <button type="button" className="btn btn-sm btn-secondary"
              onClick={() => setShowForm(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* ── Component table ───────────────────────────────────────────── */}
      {items.length === 0 && !showForm ? (
        <div className="inv-empty">
          <div className="inv-empty-icon">⊟</div>
          <p>Your inventory is empty.</p>
          <p className="inv-empty-hint">Add components manually or import from your current project.</p>
          <button className="btn btn-sm btn-primary" onClick={openAdd}>Add First Component</button>
        </div>
      ) : (
        <div className="inv-table-wrap">
          <table className="inv-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Category</th>
                <th>Package</th>
                <th>MPN</th>
                <th className="inv-col-qty">Qty</th>
                <th>Notes</th>
                <th className="inv-col-actions"></th>
              </tr>
            </thead>
            <tbody>
              {visible.map(item => {
                const lowStock = item.low_stock_threshold > 0 && item.quantity <= item.low_stock_threshold;
                const outOfStock = item.quantity === 0;
                return (
                  <tr key={item.id} className={outOfStock ? "inv-row-out" : lowStock ? "inv-row-low" : ""}>
                    <td className="inv-cell-name">
                      <span className="inv-name">{item.name}</span>
                      {outOfStock && <span className="inv-badge inv-badge-out">out</span>}
                      {!outOfStock && lowStock && <span className="inv-badge inv-badge-low">low</span>}
                    </td>
                    <td><span className="inv-cat">{item.category}</span></td>
                    <td><code className="inv-pkg">{item.package || "—"}</code></td>
                    <td><code className="inv-mpn">{item.mpn || "—"}</code></td>
                    <td className="inv-col-qty">
                      <div className="inv-qty-ctrl">
                        <button className="inv-qty-btn" onClick={() => handleQtyChange(item.id, -1)} title="−1">−</button>
                        <input
                          className="inv-qty-input"
                          type="number"
                          min="0"
                          value={item.quantity}
                          onChange={e => handleQtyInput(item.id, e.target.value)}
                        />
                        <button className="inv-qty-btn" onClick={() => handleQtyChange(item.id, 1)} title="+1">+</button>
                      </div>
                    </td>
                    <td className="inv-cell-notes">{item.notes || "—"}</td>
                    <td className="inv-col-actions">
                      <button className="inv-action-btn" title="Edit" onClick={() => openEdit(item)}>✎</button>
                      <button className="inv-action-btn inv-action-del" title="Delete"
                        onClick={() => { if (confirm(`Remove "${item.name}" from inventory?`)) handleDelete(item.id); }}>✕</button>
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && items.length > 0 && (
                <tr>
                  <td colSpan={7} className="inv-no-results">No components match your search.</td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="inv-footer">
            {items.length} component{items.length !== 1 ? "s" : ""} total
            {visible.length !== items.length && ` · ${visible.length} shown`}
            {lowStockCount > 0 && ` · ${lowStockCount} low/out of stock`}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function categoryFromType(type: string): string {
  const t = type.toLowerCase();
  if (t.includes("esp") || t.includes("arduino") || t.includes("stm") || t.includes("mcu") || t.includes("microcontroller") || t.includes("rp2")) return "Microcontroller";
  if (t.includes("sensor") || t.includes("bme") || t.includes("bmp") || t.includes("dht") || t.includes("mpu") || t.includes("imu")) return "Sensor";
  if (t.includes("display") || t.includes("lcd") || t.includes("oled") || t.includes("tft")) return "Display";
  if (t.includes("relay")) return "Relay";
  if (t.includes("motor") || t.includes("servo") || t.includes("stepper")) return "Motor Driver";
  if (t.includes("led")) return "LED";
  if (t.includes("button") || t.includes("switch")) return "Mechanical";
  if (t.includes("wifi") || t.includes("bt") || t.includes("radio") || t.includes("nrf") || t.includes("lora")) return "RF/Wireless";
  if (t.includes("power") || t.includes("buck") || t.includes("ldo") || t.includes("boost") || t.includes("charger")) return "Power";
  return "Other";
}
