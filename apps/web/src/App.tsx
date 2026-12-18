import type { ReactElement } from "react";
import { Chat } from "./Chat";
import { Games } from "./Games";
import { Home } from "./Home";
import { Organizer } from "./Organizer";

export function App(): ReactElement {
  const pathname = window.location.pathname;
  if (pathname === "/games" || pathname === "/games/") return <Games />;
  if (pathname.startsWith("/games/")) {
    let id = pathname.slice("/games/".length);
    try {
      id = decodeURIComponent(id);
    } catch {
      return <Games />;
    }
    return <Chat gameId={id} />;
  }
  if (pathname === "/organizer" || pathname === "/organizer/") return <Organizer />;
  if (pathname.startsWith("/chat")) return <Chat />;
  return <Home />;
}
