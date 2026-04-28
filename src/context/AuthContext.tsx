import { createContext, useState, useContext, ReactNode, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { User } from '@supabase/supabase-js';

export type UserRole = 'admin' | null;

interface AuthContextType {
  role: UserRole;
  isAuthenticated: boolean;
  user: User | null;
  loading: boolean;
  logout: () => Promise<void>;
  setRoleOverride: (role: UserRole) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<UserRole>(null);

  const fetchProfileRole = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', userId)
        .single();
        
      if (!error && data) {
        setRole(data.role as UserRole);
      } else {
        console.warn('Profile fetch error or no data:', error);
        setRole(null); // Not authenticated = anonymous customer
      }
    } catch (e) {
      console.error('Failed to fetch profile:', e);
      setRole(null);
    }
  };

  useEffect(() => {
    console.log('AuthContext: Initializing auth...');
    let timeoutId: NodeJS.Timeout;

    const initializeAuth = async () => {
      try {
        console.log('AuthContext: Getting session...');
        // Get initial session with timeout
        const sessionPromise = supabase.auth.getSession();
        const timeoutPromise = new Promise((_, reject) => {
          timeoutId = setTimeout(() => reject(new Error('Auth timeout')), 10000); // 10 second timeout
        });

        const { data: { session } } = await Promise.race([sessionPromise, timeoutPromise]) as any;
        console.log('AuthContext: Session received:', !!session);
        
        setUser(session?.user ?? null);
        if (session?.user) {
          console.log('AuthContext: Fetching profile for user:', session.user.id);
          await fetchProfileRole(session.user.id);
        } else {
          setRole(null);
        }
      } catch (error) {
        console.error('AuthContext: Auth initialization failed:', error);
        setUser(null);
        setRole(null);
      } finally {
        console.log('AuthContext: Setting loading to false');
        setLoading(false);
        if (timeoutId) clearTimeout(timeoutId);
      }
    };

    initializeAuth();

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (_event, session) => {
      console.log('AuthContext: Auth state changed:', _event, !!session);
      setUser(session?.user ?? null);
      if (session?.user) {
        await fetchProfileRole(session.user.id);
      } else {
        setRole(null);
      }
      setLoading(false);
    });

    return () => {
      subscription.unsubscribe();
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, []);

  const logout = async () => {
    await supabase.auth.signOut();
  };

  const setRoleOverride = (newRole: UserRole) => {
    setRole(newRole);
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ role, isAuthenticated: !!user, user, loading, logout, setRoleOverride }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
