import { HashRouter, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import Dashboard from "./pages/Dashboard";
import Characters from "./pages/Characters";
import Story from "./pages/Story";
import Universe from "./pages/Universe";
import Timeline from "./pages/Timeline";
import Ideas from "./pages/Ideas";
import Tasks from "./pages/Tasks";
import AIExport from "./pages/AIExport";

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/characters" element={<Characters />} />
          <Route path="/story" element={<Story />} />
          <Route path="/universe" element={<Universe />} />
          <Route path="/timeline" element={<Timeline />} />
          <Route path="/ideas" element={<Ideas />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/export" element={<AIExport />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
