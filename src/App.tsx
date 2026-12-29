import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { AppShell } from './components/layout/AppShell';
import { AuthPage } from './pages/AuthPage';
import { Dashboard } from './pages/Dashboard';
import { CreateClips } from './pages/CreateClips';
import { Streamers } from './pages/Streamers';
import { VideoLibrary } from './pages/VideoLibrary';
import { Editor } from './pages/Editor';
import { AudioLibrary } from './pages/AudioLibrary';
import { Publishing } from './pages/Publishing';
import { ContentCalendar } from './pages/ContentCalendar';
import { Analytics } from './pages/Analytics';
import { Research } from './pages/Research';
import { AISettings } from './pages/AISettings';
import { Settings } from './pages/Settings';

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0B0F] text-sm text-[#A1A1B2]">
        Loading FrameDrop...
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/create" element={<CreateClips />} />
        <Route path="/streamers" element={<Streamers />} />
        <Route path="/library" element={<VideoLibrary />} />
        <Route path="/editor" element={<Editor />} />
        <Route path="/editor/:clipId" element={<Editor />} />
        <Route path="/audio" element={<AudioLibrary />} />
        <Route path="/publishing" element={<Publishing />} />
        <Route path="/calendar" element={<ContentCalendar />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/research" element={<Research />} />
        <Route path="/ai-settings" element={<AISettings />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
