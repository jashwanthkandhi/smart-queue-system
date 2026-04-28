import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { Navbar } from '@/components/Navbar'
import { LandingPage } from '@/pages/LandingPage'
import { JoinQueuePage } from '@/pages/JoinQueuePage'
import { LiveStatusPage } from '@/pages/LiveStatusPage'
import { TokenQRPage } from '@/pages/TokenQRPage'
import { AdminDashboard } from '@/pages/AdminDashboard'
import { AdminLoginPage } from '@/pages/AdminLoginPage'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { ToastProvider } from '@/components/ui/Toast'
import { AuthProvider } from '@/context/AuthContext'

function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Router>
          <div className="min-h-screen bg-background">
            <Navbar />
            <div className="pt-16">
              <Routes>
                {/* Auth Routes */}
                <Route path="/admin-login" element={<AdminLoginPage />} />

                {/* Public Routes */}
                <Route path="/" element={<LandingPage />} />

                {/* Public Customer Routes */}
                <Route path="/join" element={<JoinQueuePage />} />
                <Route path="/status" element={<LiveStatusPage />} />
                <Route path="/token" element={<TokenQRPage />} />

                {/* Admin Protected Routes */}
                <Route
                  path="/admin"
                  element={
                    <ProtectedRoute requiredRole="admin">
                      <AdminDashboard />
                    </ProtectedRoute>
                  }
                />

                {/* Catch all */}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
          </div>
        </Router>
      </AuthProvider>
    </ToastProvider>
  )
}

export default App
