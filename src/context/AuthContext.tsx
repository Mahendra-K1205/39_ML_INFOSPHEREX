import React, { createContext, useContext, useEffect, useMemo, useReducer } from 'react';

type AuthRole = 'student' | 'teacher';

interface AuthState {
  rollNo: string;
  role: AuthRole;
  isLoggedIn: boolean;
}

type AuthAction =
  | { type: 'LOGIN'; payload: { rollNo: string; role: AuthRole } }
  | { type: 'LOGOUT' };

interface AuthContextValue extends AuthState {
  login: (rollNo: string, role: AuthRole) => void;
  logout: () => void;
}

const AUTH_STORAGE_KEY = 'eduos_auth_context';

const defaultAuthState: AuthState = {
  rollNo: '',
  role: 'student',
  isLoggedIn: false
};

const normalizeRollNo = (rollNo: string) => (rollNo || '').trim().toUpperCase();

const authReducer = (state: AuthState, action: AuthAction): AuthState => {
  switch (action.type) {
    case 'LOGIN': {
      const normalizedRollNo = normalizeRollNo(action.payload.rollNo);
      return {
        rollNo: normalizedRollNo,
        role: action.payload.role,
        isLoggedIn: !!normalizedRollNo
      };
    }
    case 'LOGOUT':
      return defaultAuthState;
    default:
      return state;
  }
};

const getInitialAuthState = (): AuthState => {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return defaultAuthState;

    const parsed = JSON.parse(raw);
    const role: AuthRole = parsed?.role === 'teacher' ? 'teacher' : 'student';
    const rollNo = normalizeRollNo(parsed?.rollNo || '');
    const isLoggedIn = !!parsed?.isLoggedIn && !!rollNo;

    return {
      rollNo,
      role,
      isLoggedIn
    };
  } catch {
    return defaultAuthState;
  }
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(authReducer, defaultAuthState, getInitialAuthState);

  useEffect(() => {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      login: (rollNo, role) => {
        dispatch({ type: 'LOGIN', payload: { rollNo, role } });
      },
      logout: () => {
        dispatch({ type: 'LOGOUT' });
      }
    }),
    [state]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
