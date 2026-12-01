import { createRoot } from "react-dom/client";
import { HostStudy, StudyEnvironment } from "./StudyApp.js";

const root = typeof document !== "undefined" ? document.getElementById("root") : null;
if (root) {
  createRoot(root).render(<HostStudy />);
}

export { HostStudy, StudyEnvironment };