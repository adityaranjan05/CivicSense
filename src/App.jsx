import React, { Suspense, lazy, useEffect, useState } from 'react';
import { CivicProvider, useCivic } from './context/CivicContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import LandingPage from './components/LandingPage';
import Header from './components/Header';
import HomePage from './components/HomePage';
import AuthModal from './components/AuthModal';
import ToastContainer from './components/ToastContainer';
import Footer from './components/Footer';
import { WifiOff, Loader2 } from 'lucide-react';

// Code-split heavy views and modals for faster initial load
const CitizenFeed = lazy(() => import('./components/CitizenFeed'));
const MapExplorer = lazy(() => import('./components/MapExplorer'));
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const WardLeaderboard = lazy(() => import('./components/WardLeaderboard'));
const ReportWizardModal = lazy(() => import('./components/ReportWizardModal'));
const IssueDetailModal = lazy(() => import('./components/IssueDetailModal'));
const ReceiptModal = lazy(() => import('./components/ReceiptModal'));
const CivicKarmaModal = lazy(() => import('./components/CivicKarmaModal'));
const QuickSearchModal = lazy(() => import('./components/QuickSearchModal'));
const HelpBotWidget = lazy(() => import('./components/HelpBotWidget'));

function ViewFallback() {
  return (
    <div className="flex items-center justify-center min-h-[45vh]">
      <Loader2 className="w-7 h-7 text-blue-500 animate-spin" />
    </div>
  );
}

// ── Main App Layout (only rendered after sign-in) ─────────────────────────────
function MainLayout() {
  const {
    activeTab,
    isReportModalOpen,
    setIsReportModalOpen,
    setReportDraft,
    selectedIssue,
    setSelectedIssue,
    selectedForManage,
    setSelectedForManage,
    receiptIssue,
    setReceiptIssue,
    isKarmaModalOpen,
    setIsKarmaModalOpen,
    isOnline,
    offlineQueue
  } = useCivic();

  const { isAuthModalOpen, closeAuthModal } = useAuth();
  const [isQuickSearchOpen, setIsQuickSearchOpen] = useState(false);

  // Global keyboard shortcuts: Ctrl+K / Cmd+K for Quick Search, Esc to close active modal
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsQuickSearchOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        if (isQuickSearchOpen) {
          setIsQuickSearchOpen(false);
        } else if (receiptIssue) {
          setReceiptIssue(null);
        } else if (selectedIssue) {
          setSelectedIssue(null);
        } else if (isReportModalOpen) {
          setIsReportModalOpen(false);
          setReportDraft(null);
        } else if (isKarmaModalOpen) {
          setIsKarmaModalOpen(false);
        } else if (selectedForManage) {
          setSelectedForManage(null);
        } else if (isAuthModalOpen) {
          closeAuthModal();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isQuickSearchOpen,
    receiptIssue,
    selectedIssue,
    isReportModalOpen,
    isKarmaModalOpen,
    selectedForManage,
    isAuthModalOpen,
    setReceiptIssue,
    setSelectedIssue,
    setIsReportModalOpen,
    setReportDraft,
    setIsKarmaModalOpen,
    setSelectedForManage,
    closeAuthModal
  ]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 transition-colors duration-200 antialiased selection:bg-blue-500/20 selection:text-blue-600 dark:selection:text-blue-400">
      {/* Offline Alert Banner */}
      {!isOnline && (
        <div className="bg-amber-600 text-white text-xs px-4 py-2 font-semibold text-center flex items-center justify-center gap-2 shadow-sm">
          <WifiOff className="w-4 h-4 animate-pulse" />
          <span>Offline Mode: Submissions stored locally and will auto-sync once reconnected.</span>
          {offlineQueue?.length > 0 && (
            <span className="bg-amber-800 px-2 py-0.5 rounded font-mono font-bold text-[11px]">
              {offlineQueue.length} Pending Sync
            </span>
          )}
        </div>
      )}

      <Header onOpenQuickSearch={() => setIsQuickSearchOpen(true)} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-6">
        <Suspense fallback={<ViewFallback />}>
          {activeTab === 'home'  && <HomePage />}
          {activeTab === 'feed'  && <CitizenFeed />}
          {activeTab === 'map'   && <MapExplorer />}
          {activeTab === 'wards' && <WardLeaderboard />}
          {activeTab === 'admin' && <AdminDashboard />}
          {!['home', 'feed', 'map', 'wards', 'admin'].includes(activeTab) && <HomePage />}
        </Suspense>
      </main>

      <Suspense fallback={null}>
        {isReportModalOpen && (
          <ReportWizardModal
            isOpen={isReportModalOpen}
            onClose={() => {
              setIsReportModalOpen(false);
              setReportDraft(null);
            }}
          />
        )}

        {selectedIssue && (
          <IssueDetailModal issue={selectedIssue} onClose={() => setSelectedIssue(null)} />
        )}

        {receiptIssue && (
          <ReceiptModal issue={receiptIssue} onClose={() => setReceiptIssue(null)} />
        )}

        {isKarmaModalOpen && (
          <CivicKarmaModal isOpen={isKarmaModalOpen} onClose={() => setIsKarmaModalOpen(false)} />
        )}

        {isQuickSearchOpen && (
          <QuickSearchModal isOpen={isQuickSearchOpen} onClose={() => setIsQuickSearchOpen(false)} />
        )}

        <HelpBotWidget />
      </Suspense>

      <AuthModal />
      <ToastContainer />
      <Footer />
    </div>
  );
}

// ── Root: shows LandingPage or app depending on auth state ────────────────────
function RootRouter() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#060b18]">
        <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
      </div>
    );
  }

  return user ? <MainLayout /> : <LandingPage />;
}

// ── App root ──────────────────────────────────────────────────────────────────
export default function App() {
  return (
    <CivicProvider>
      <AuthProvider>
        <RootRouter />
      </AuthProvider>
    </CivicProvider>
  );
}
