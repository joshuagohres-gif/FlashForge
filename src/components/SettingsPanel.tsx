import { useEffect, useState, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";

export default function SettingsPanel() {
  const [model, setModel] = useState("");
  const [workingDir, setWorkingDir] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    invoke<string>("get_model").then(setModel);
    invoke<string>("get_working_dir").then(setWorkingDir);
  }, []);

  const handleSaveModel = useCallback(
    async (e: React.ChangeEvent<HTMLSelectElement>) => {
      const newModel = e.target.value;
      setModel(newModel);
      await invoke("set_model", { model: newModel });
      flashSaved();
    },
    []
  );

  const handleSaveDir = useCallback(async () => {
    await invoke("set_working_dir", { dir: workingDir });
    flashSaved();
  }, [workingDir]);

  const handleDirKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        handleSaveDir();
      }
    },
    [handleSaveDir]
  );

  const flashSaved = () => {
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="settings-panel">
      <h2>Settings</h2>

      <div className="settings-section">
        <h3>Model</h3>
        <p className="settings-desc">
          Select which Claude model to use. Uses your Claude Code authentication.
        </p>
        <select
          className="settings-input"
          value={model}
          onChange={handleSaveModel}
        >
          <option value="sonnet">Claude Sonnet (fast)</option>
          <option value="opus">Claude Opus (powerful)</option>
          <option value="haiku">Claude Haiku (light)</option>
        </select>
      </div>

      <div className="settings-section">
        <h3>Working Directory</h3>
        <p className="settings-desc">
          Directory where firmware projects are created and built.
        </p>
        <div className="settings-row">
          <input
            type="text"
            className="settings-input"
            value={workingDir}
            onChange={(e) => setWorkingDir(e.target.value)}
            onKeyDown={handleDirKeyDown}
            placeholder="/home/user/projects"
          />
          <button className="btn btn-primary" onClick={handleSaveDir}>
            Save
          </button>
        </div>
      </div>

      <div className="settings-section">
        <h3>Backend</h3>
        <p className="settings-desc">
          FlashForge uses Claude Code CLI as its backend. Ensure{" "}
          <code className="inline-code">claude</code> is installed and
          authenticated.
        </p>
      </div>

      {saved && <div className="settings-toast">Settings saved</div>}
    </div>
  );
}
