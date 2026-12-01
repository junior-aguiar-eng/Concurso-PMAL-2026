import { createRoot } from "react-dom/client";
import { Dashboard, HostDashboard, validateSnapshot } from "./DashboardApp.js";

const root = typeof document !== "undefined" ? document.getElementById("root") : null;
if (root) {
  createRoot(root).render(<HostDashboard />);
}

export { Dashboard, HostDashboard, validateSnapshot };