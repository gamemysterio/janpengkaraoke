import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { HostProvider } from "./host/HostContext";
import { HostLayout } from "./host/HostLayout";
import { QueuePage } from "./host/QueuePage";
import { GroupsPage } from "./host/GroupsPage";
import { SettingsPage } from "./host/SettingsPage";
import { JoinPage } from "./pages/JoinPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/join" element={<JoinPage />} />
        <Route
          element={
            <HostProvider>
              <HostLayout />
            </HostProvider>
          }
        >
          <Route index element={null} />
          <Route path="stage/:stageNumber" element={null} />
          <Route path="queue" element={<QueuePage />} />
          <Route path="groups" element={<GroupsPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
