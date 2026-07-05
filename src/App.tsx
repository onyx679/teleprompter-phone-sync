import { ControllerView } from "./ControllerView";
import { DisplayView } from "./DisplayView";

export const App = () => {
  const path = window.location.pathname;

  if (path.startsWith("/display")) {
    return <DisplayView />;
  }

  return <ControllerView />;
};
