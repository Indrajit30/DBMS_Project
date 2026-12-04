import { createRoot } from "react-dom/client";
import { ManagerApp } from "./ManagerApp";
import { httpApi } from "./adapters/http";
import { mockApi } from "./adapters/mock";
import "./manager.css";

// ?mode=mock shows the labelled, made-up scenario. Anything else uses the real API.
const mock = new URLSearchParams(location.search).get("mode") === "mock";
createRoot(document.getElementById("root")!).render(<ManagerApp api={mock ? mockApi : httpApi} />);
