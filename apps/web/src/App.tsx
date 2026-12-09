import type { ReactElement } from "react";
import { Chat } from "./Chat";
import { Home } from "./Home";

export function App(): ReactElement {
  return window.location.pathname.startsWith("/chat") ? <Chat /> : <Home />;
}
