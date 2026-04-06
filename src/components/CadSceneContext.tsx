import { createContext, useContext } from "react";
import type { CadViewerHandle } from "./CadViewer";

/**
 * Shared context for accessing the CadViewer's Three.js scene.
 * ManufacturingOrchestrator uses this to export the current model
 * without prop drilling through the component tree.
 */
export const CadSceneContext = createContext<React.RefObject<CadViewerHandle | null> | null>(null);

export function useCadScene() {
  return useContext(CadSceneContext);
}
