// Headless location tasks MUST be registered before React mounts.
import "./src/services/tracking";
import { registerRootComponent } from "expo";
import App from "./App";
registerRootComponent(App);
