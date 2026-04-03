export interface MaterialPreset {
  name: string;
  category: string;
  color: string;
  metalness: number;
  roughness: number;
  opacity: number;
  density?: number;        // g/cm3
  tensileStrength?: number; // MPa
  yieldStrength?: number;   // MPa
  heatDeflection?: number;  // Celsius
  ior?: number;             // index of refraction
  description: string;
}

export const MATERIAL_PRESETS: MaterialPreset[] = [
  // ── 3D Printing Plastics ──
  { name: "PLA", category: "3D Printing", color: "#E8DCC8", metalness: 0.0, roughness: 0.45, opacity: 1.0, density: 1.24, tensileStrength: 55, yieldStrength: 50, heatDeflection: 55, description: "Polylactic acid — biodegradable, easy to print" },
  { name: "ABS", category: "3D Printing", color: "#F5F0E6", metalness: 0.0, roughness: 0.50, opacity: 1.0, density: 1.04, tensileStrength: 40, yieldStrength: 35, heatDeflection: 98, description: "Acrylonitrile butadiene styrene — tough, heat resistant" },
  { name: "PETG", category: "3D Printing", color: "#E8E8E8", metalness: 0.0, roughness: 0.35, opacity: 0.92, density: 1.27, tensileStrength: 50, yieldStrength: 42, heatDeflection: 70, description: "Polyethylene terephthalate glycol — strong, semi-transparent" },
  { name: "Nylon PA6", category: "3D Printing", color: "#F0EDE4", metalness: 0.0, roughness: 0.40, opacity: 0.95, density: 1.14, tensileStrength: 70, yieldStrength: 60, heatDeflection: 85, description: "Polyamide 6 — flexible, durable, chemical resistant" },
  { name: "Resin (Standard)", category: "3D Printing", color: "#D4D0C8", metalness: 0.0, roughness: 0.20, opacity: 0.90, density: 1.18, tensileStrength: 55, yieldStrength: 45, heatDeflection: 60, description: "Standard UV photopolymer resin — smooth, detailed" },
  { name: "TPU 95A", category: "3D Printing", color: "#E6E2DA", metalness: 0.0, roughness: 0.55, opacity: 1.0, density: 1.21, tensileStrength: 35, yieldStrength: 25, heatDeflection: 60, description: "Thermoplastic polyurethane — flexible, elastic" },
  { name: "ASA", category: "3D Printing", color: "#F2EDE4", metalness: 0.0, roughness: 0.48, opacity: 1.0, density: 1.07, tensileStrength: 45, yieldStrength: 38, heatDeflection: 95, description: "Acrylonitrile styrene acrylate — UV resistant, outdoor use" },
  { name: "Polycarbonate", category: "3D Printing", color: "#E0DDD8", metalness: 0.0, roughness: 0.25, opacity: 0.85, density: 1.20, tensileStrength: 65, yieldStrength: 55, heatDeflection: 140, description: "PC — very strong, heat resistant, semi-transparent" },

  // ── Metals (colors from physicallybased.info sRGB values) ──
  { name: "Aluminum 6061", category: "Metal", color: "#C8CBCC", metalness: 1.0, roughness: 0.35, opacity: 1.0, density: 2.70, tensileStrength: 310, yieldStrength: 276, description: "General-purpose aluminum alloy — lightweight, machinable" },
  { name: "Aluminum (Brushed)", category: "Metal", color: "#D0D3D4", metalness: 1.0, roughness: 0.55, opacity: 1.0, density: 2.70, tensileStrength: 310, yieldStrength: 276, description: "Brushed aluminum finish" },
  { name: "Aluminum (Anodized Black)", category: "Metal", color: "#2A2D30", metalness: 0.7, roughness: 0.30, opacity: 1.0, density: 2.70, tensileStrength: 310, yieldStrength: 276, description: "Black anodized aluminum" },
  { name: "Stainless Steel 304", category: "Metal", color: "#A8A198", metalness: 1.0, roughness: 0.40, opacity: 1.0, density: 8.00, tensileStrength: 515, yieldStrength: 205, description: "Austenitic stainless steel — corrosion resistant" },
  { name: "Carbon Steel 1018", category: "Metal", color: "#6E675F", metalness: 1.0, roughness: 0.50, opacity: 1.0, density: 7.87, tensileStrength: 440, yieldStrength: 370, description: "Low carbon steel — general structural use" },
  { name: "Copper", category: "Metal", color: "#E09070", metalness: 1.0, roughness: 0.25, opacity: 1.0, density: 8.94, tensileStrength: 400, yieldStrength: 70, description: "Pure copper — excellent thermal/electrical conductor" },
  { name: "Brass", category: "Metal", color: "#D4B44C", metalness: 1.0, roughness: 0.30, opacity: 1.0, density: 8.60, tensileStrength: 365, yieldStrength: 125, description: "Copper-zinc alloy — decorative, machinable" },
  { name: "Bronze", category: "Metal", color: "#B08050", metalness: 1.0, roughness: 0.40, opacity: 1.0, density: 8.80, tensileStrength: 310, yieldStrength: 150, description: "Copper-tin alloy — bearings, bushings" },
  { name: "Titanium Ti-6Al-4V", category: "Metal", color: "#706058", metalness: 1.0, roughness: 0.45, opacity: 1.0, density: 4.43, tensileStrength: 950, yieldStrength: 830, description: "Aerospace grade titanium alloy" },
  { name: "Gold", category: "Metal", color: "#FFD700", metalness: 1.0, roughness: 0.15, opacity: 1.0, density: 19.32, tensileStrength: 120, yieldStrength: 55, description: "Pure gold — highly reflective" },
  { name: "Silver", category: "Metal", color: "#E8E8E0", metalness: 1.0, roughness: 0.20, opacity: 1.0, density: 10.49, tensileStrength: 170, yieldStrength: 110, description: "Pure silver — highest electrical conductivity" },
  { name: "Cast Iron", category: "Metal", color: "#807870", metalness: 1.0, roughness: 0.65, opacity: 1.0, density: 7.20, tensileStrength: 250, yieldStrength: 165, description: "Gray cast iron — good compression strength" },
  { name: "Nickel", category: "Metal", color: "#B0A898", metalness: 1.0, roughness: 0.35, opacity: 1.0, density: 8.90, tensileStrength: 380, yieldStrength: 100, description: "Pure nickel — corrosion resistant, magnetic" },

  // ── Other Engineering Materials ──
  { name: "Wood (Oak)", category: "Organic", color: "#B5894E", metalness: 0.0, roughness: 0.70, opacity: 1.0, density: 0.72, tensileStrength: 50, yieldStrength: 40, description: "Red oak hardwood" },
  { name: "Wood (Maple)", category: "Organic", color: "#D4B896", metalness: 0.0, roughness: 0.65, opacity: 1.0, density: 0.63, tensileStrength: 55, yieldStrength: 44, description: "Hard maple — dense, durable" },
  { name: "Wood (Walnut)", category: "Organic", color: "#5C4033", metalness: 0.0, roughness: 0.68, opacity: 1.0, density: 0.55, tensileStrength: 45, yieldStrength: 35, description: "Black walnut — rich color, fine grain" },
  { name: "Plywood (Birch)", category: "Organic", color: "#C8B080", metalness: 0.0, roughness: 0.60, opacity: 1.0, density: 0.68, tensileStrength: 40, yieldStrength: 30, description: "Baltic birch plywood" },
  { name: "Carbon Fiber (CFRP)", category: "Composite", color: "#1A1A1A", metalness: 0.0, roughness: 0.30, opacity: 1.0, density: 1.60, tensileStrength: 600, yieldStrength: 500, description: "Carbon fiber reinforced polymer — very strong, lightweight" },
  { name: "Fiberglass (GFRP)", category: "Composite", color: "#F0E8D0", metalness: 0.0, roughness: 0.45, opacity: 0.85, density: 1.80, tensileStrength: 200, yieldStrength: 150, description: "Glass fiber reinforced polymer" },
  { name: "Acrylic (PMMA)", category: "Plastic", color: "#E8E8F0", metalness: 0.0, roughness: 0.10, opacity: 0.15, density: 1.18, tensileStrength: 70, yieldStrength: 60, ior: 1.492, description: "Polymethyl methacrylate — clear, glass-like plastic" },
  { name: "Delrin (POM)", category: "Plastic", color: "#F5F0E8", metalness: 0.0, roughness: 0.35, opacity: 1.0, density: 1.41, tensileStrength: 70, yieldStrength: 65, description: "Polyoxymethylene — low friction, dimensionally stable" },
  { name: "HDPE", category: "Plastic", color: "#F0F0F0", metalness: 0.0, roughness: 0.50, opacity: 0.92, density: 0.95, tensileStrength: 32, yieldStrength: 26, description: "High-density polyethylene — chemical resistant, food safe" },
  { name: "Rubber (Natural)", category: "Elastomer", color: "#2C2C2C", metalness: 0.0, roughness: 0.85, opacity: 1.0, density: 0.92, tensileStrength: 25, yieldStrength: 15, description: "Natural rubber — high elasticity" },
  { name: "Silicone", category: "Elastomer", color: "#D8D8E0", metalness: 0.0, roughness: 0.75, opacity: 0.80, density: 1.10, tensileStrength: 10, yieldStrength: 6, description: "Silicone rubber — heat resistant, flexible, biocompatible" },
  { name: "Glass (Soda-Lime)", category: "Glass/Ceramic", color: "#E8F0F0", metalness: 0.0, roughness: 0.05, opacity: 0.10, density: 2.50, tensileStrength: 45, yieldStrength: 30, ior: 1.52, description: "Standard glass — transparent, brittle" },
  { name: "Borosilicate Glass", category: "Glass/Ceramic", color: "#E0ECF0", metalness: 0.0, roughness: 0.05, opacity: 0.08, density: 2.23, tensileStrength: 50, yieldStrength: 35, ior: 1.474, description: "Heat-resistant glass (Pyrex)" },
  { name: "Ceramic (Alumina)", category: "Glass/Ceramic", color: "#F0EDE8", metalness: 0.0, roughness: 0.40, opacity: 1.0, density: 3.95, tensileStrength: 300, yieldStrength: 250, description: "Aluminum oxide — hard, heat resistant, electrical insulator" },
  { name: "Concrete", category: "Composite", color: "#B0ADA8", metalness: 0.0, roughness: 0.90, opacity: 1.0, density: 2.40, tensileStrength: 5, yieldStrength: 3, description: "Standard concrete — strong in compression" },
  { name: "Leather", category: "Organic", color: "#8B6038", metalness: 0.0, roughness: 0.75, opacity: 1.0, density: 0.86, description: "Vegetable-tanned leather" },
  { name: "Cork", category: "Organic", color: "#C8A870", metalness: 0.0, roughness: 0.80, opacity: 1.0, density: 0.16, description: "Natural cork — compressible, moisture resistant" },

  // ── PCB / Electronics ──
  { name: "FR-4 (PCB)", category: "Electronics", color: "#1A6030", metalness: 0.0, roughness: 0.55, opacity: 1.0, density: 1.85, description: "Fiberglass PCB substrate — standard green" },
  { name: "Solder (Tin-Lead)", category: "Electronics", color: "#C0C0B0", metalness: 0.9, roughness: 0.35, opacity: 1.0, density: 8.50, description: "60/40 tin-lead solder" },
  { name: "Kapton (Polyimide)", category: "Electronics", color: "#D4880C", metalness: 0.0, roughness: 0.30, opacity: 0.70, density: 1.42, description: "Polyimide film — heat resistant, flexible circuits" },
];

export const MATERIAL_CATEGORIES = [...new Set(MATERIAL_PRESETS.map((m) => m.category))];

export function getMaterialsByCategory(): Record<string, MaterialPreset[]> {
  const result: Record<string, MaterialPreset[]> = {};
  for (const mat of MATERIAL_PRESETS) {
    if (!result[mat.category]) result[mat.category] = [];
    result[mat.category].push(mat);
  }
  return result;
}

export function findMaterial(name: string): MaterialPreset | undefined {
  return MATERIAL_PRESETS.find((m) => m.name.toLowerCase() === name.toLowerCase());
}

export function materialToThreeParams(mat: MaterialPreset) {
  return {
    color: mat.color,
    metalness: mat.metalness,
    roughness: mat.roughness,
    transparent: mat.opacity < 1.0,
    opacity: mat.opacity,
  };
}
