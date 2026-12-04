import { createRoot } from "react-dom/client";
import { ManagerApp } from "../features/manager/ManagerApp";
import { httpApi } from "../features/manager/adapters/http";
import "../features/manager/manager.css";
createRoot(document.getElementById("root")!).render(
  <ManagerApp api={httpApi} />,
);
