import { createRoot } from "react-dom/client";
import { WarehouseApp } from "../features/warehouse/WarehouseApp";
import "./warehouse.css";
createRoot(document.getElementById("root")!).render(<WarehouseApp />);
