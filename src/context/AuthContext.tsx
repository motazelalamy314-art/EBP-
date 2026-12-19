import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import {
  type AuthSession,
  type AuthUserAccount,
  buildDiscoveryFallbackNotice,
  discoverOfficialSubjectsFromApi,
  generatePasswordSalt,
  getStudySystemOption,
  getUserStateStorageKey,
  getYearOfStudyOption,
  hashPasswordWithSalt,
  loadAuthSession,
  loadAuthUsers,
  mapDiscoveredSubjectsToSubjectData,
  normalizeAuthName,
  saveAuthSession,
  saveAuthUsers,
  validateSignUpInput,
  verifyPasswordWithSalt,
} from '../utils/authLogic';
import { STORAGE_KEY, createInitialState } from '../utils/studyLogic';
import {
  createThemeConfigFromPreset,
  isLightColor,
  loadThemeConfigFromStorage,
} from '../utils/themeManager';
import type { AppState, SubjectData } from '../types/study';

export interface SignUpFormInput {
  name: string;
  yearOfBirth: string;
  studySystem: string;
  customStudySystem?: string;
  yearOfStudy: string;
  password: string;
}

export interface SignUpResult {
  ok: boolean;
  user?: AuthUserAccount;
  discoveryFallbackUsed?: boolean;
  discoveryNotice?: string;
  error?: string;
}

export interface LoginResult {
  ok: boolean;
  user?: AuthUserAccount;
  error?: string;
}

interface AuthContextValue {
  session: AuthSession | null;
  currentUser: AuthUserAccount | null;
  isGuest: boolean;
  isAuthenticated: boolean;
  /** Returns authenticated user's name for personalized AI addressing, or undefined in Guest Mode. */
  personalizedStudentName: string | undefined;
  /** Isolated localStorage key for the active session (per-user key for accounts, legacy STORAGE_KEY for guests). */
  activeStateStorageKey: string;
  isDiscoveringSubjects: boolean;
  discoveryNotice: string | null;
  discoveryNoticeVariant: 'success' | 'warning' | null;
  needsSubjectRetry: boolean;
  clearDiscoveryNotice: () => void;
  signUp: (input: SignUpFormInput) => Promise<SignUpResult>;
  login: (name: string, password: string) => Promise<LoginResult>;
  enterGuestMode: () => void;
  logout: () => void;
  retryDiscoverSubjects: (options?: {
    preferredModel?: string;
  }) => Promise<{ ok: boolean; subjects?: SubjectData[]; message: string; reason?: string }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function createUserInitialStateWithSubjects(subjects: SubjectData[]): AppState {
  const initial = createInitialState();
  const storedTheme = loadThemeConfigFromStorage(initial.settings.theme);
  return {
    ...initial,
    subjects: subjects.length > 0 ? subjects : initial.subjects,
    themeConfig: storedTheme,
    settings: {
      ...initial.settings,
      theme: isLightColor(storedTheme.colors.bgMain) ? 'light' : 'dark',
    },
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [users, setUsers] = useState<AuthUserAccount[]>(() => loadAuthUsers());
  const [session, setSession] = useState<AuthSession | null>(() => {
    const stored = loadAuthSession();
    if (!stored) return null;
    if (stored.mode === 'user') {
      const existingUsers = loadAuthUsers();
      const found = existingUsers.some((u) => u.id === stored.userId);
      if (!found) {
        saveAuthSession(null);
        return null;
      }
    }
    return stored;
  });
  const [isDiscoveringSubjects, setIsDiscoveringSubjects] = useState<boolean>(false);
  const [discoveryNotice, setDiscoveryNotice] = useState<string | null>(null);
  const [discoveryNoticeVariant, setDiscoveryNoticeVariant] = useState<
    'success' | 'warning' | null
  >(null);

  const currentUser = useMemo<AuthUserAccount | null>(() => {
    if (!session || session.mode !== 'user') return null;
    return users.find((u) => u.id === session.userId) || null;
  }, [session, users]);

  const isGuest = session?.mode === 'guest';
  const isAuthenticated = session?.mode === 'user' && Boolean(currentUser);
  const personalizedStudentName = isAuthenticated ? currentUser?.name : undefined;
  const needsSubjectRetry = Boolean(
    isAuthenticated &&
      currentUser &&
      (!currentUser.subjectsInitialized || currentUser.discoveredWithFallback === true)
  );

  const activeStateStorageKey =
    session?.mode === 'user' && currentUser
      ? getUserStateStorageKey(currentUser.id)
      : STORAGE_KEY;

  const clearDiscoveryNotice = useCallback(() => {
    setDiscoveryNotice(null);
    setDiscoveryNoticeVariant(null);
  }, []);

  const signUp = useCallback(
    async (input: SignUpFormInput): Promise<SignUpResult> => {
      const validation = validateSignUpInput(input);
      if (!validation.ok) {
        return { ok: false, error: validation.message };
      }

      const cleanName = input.name.trim().replace(/\s+/g, ' ');
      const nameNormalized = normalizeAuthName(cleanName);

      const latestUsers = loadAuthUsers();
      if (latestUsers.some((u) => u.nameNormalized === nameNormalized)) {
        return {
          ok: false,
          error: 'يوجد حساب مسجّل بهذا الاسم بالفعل. جرّب تسجيل الدخول أو اختر اسماً آخر.',
        };
      }

      const salt = generatePasswordSalt();
      const passwordHash = await hashPasswordWithSalt(input.password, salt);

      const sysOption = getStudySystemOption(input.studySystem);
      const yearOption = getYearOfStudyOption(input.yearOfStudy);
      const customSystem =
        input.studySystem === 'other' ? (input.customStudySystem || '').trim() : undefined;

      const userId = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const nowIso = new Date().toISOString();

      const studySystemLabel = customSystem || sysOption?.labelAr || input.studySystem;
      const yearOfStudyLabel = yearOption?.labelAr || input.yearOfStudy;

      // Run official curriculum subject discovery ONCE for brand-new sign-ups only
      setIsDiscoveringSubjects(true);
      setDiscoveryNotice(null);
      setDiscoveryNoticeVariant(null);

      let discoveredSubjects: SubjectData[] = [];
      let fallbackUsed = false;
      let noticeText: string | undefined;

      try {
        const discoveryRes = await discoverOfficialSubjectsFromApi({
          studySystem: input.studySystem,
          customStudySystem: customSystem,
          yearOfStudy: input.yearOfStudy,
        });

        if (discoveryRes.ok && discoveryRes.subjects.length >= 3) {
          discoveredSubjects = mapDiscoveredSubjectsToSubjectData(discoveryRes.subjects);
          fallbackUsed = false;
          if (discoveryRes.source === 'preset') {
            noticeText = `تم تحميل القائمة الرسمية المعتمدة محلياً لنظام «${studySystemLabel} · ${yearOfStudyLabel}» (${discoveredSubjects.length} مادة).`;
          } else if (discoveryRes.source === 'direct_ai') {
            noticeText = `تم تحميل ${discoveredSubjects.length} مادة رسمية لنظام «${studySystemLabel} · ${yearOfStudyLabel}» بنجاح.`;
          } else {
            noticeText = `تم جلب ${discoveredSubjects.length} مادة رسمية لنظام «${studySystemLabel} · ${yearOfStudyLabel}» بنجاح.`;
          }
        } else {
          fallbackUsed = true;
          noticeText =
            discoveryRes.error ||
            buildDiscoveryFallbackNotice(studySystemLabel, yearOfStudyLabel);
        }
      } catch {
        fallbackUsed = true;
        noticeText = buildDiscoveryFallbackNotice(studySystemLabel, yearOfStudyLabel);
      } finally {
        setIsDiscoveringSubjects(false);
      }

      const newUser: AuthUserAccount = {
        id: userId,
        name: cleanName,
        nameNormalized,
        yearOfBirth: validation.yearOfBirthNum,
        studySystem: input.studySystem,
        studySystemLabel,
        ...(customSystem ? { customStudySystem: customSystem } : {}),
        yearOfStudy: input.yearOfStudy,
        yearOfStudyLabel,
        passwordHash,
        passwordSalt: salt,
        // ONLY mark initialized when valid subjects for this exact system/grade were returned
        subjectsInitialized: !fallbackUsed,
        discoveredWithFallback: fallbackUsed,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      // Persist isolated user curriculum state WITHOUT touching legacy STORAGE_KEY
      const initialUserState = createUserInitialStateWithSubjects(discoveredSubjects);
      if (!initialUserState.themeConfig) {
        initialUserState.themeConfig = createThemeConfigFromPreset('meridian-dark');
      }
      try {
        window.localStorage.setItem(
          getUserStateStorageKey(userId),
          JSON.stringify(initialUserState)
        );
      } catch {
        // Ignore quota errors gracefully
      }

      const nextUsers = [newUser, ...latestUsers];
      saveAuthUsers(nextUsers);
      setUsers(nextUsers);

      const nextSession: AuthSession = {
        mode: 'user',
        userId,
        loggedInAt: nowIso,
      };
      saveAuthSession(nextSession);
      setSession(nextSession);

      if (noticeText) {
        setDiscoveryNotice(noticeText);
        setDiscoveryNoticeVariant(fallbackUsed ? 'warning' : 'success');
      }

      return {
        ok: true,
        user: newUser,
        discoveryFallbackUsed: fallbackUsed,
        discoveryNotice: noticeText,
      };
    },
    []
  );

  const login = useCallback(async (name: string, password: string): Promise<LoginResult> => {
    const cleanName = (name || '').trim();
    if (!cleanName || !password) {
      return { ok: false, error: 'يرجى إدخال الاسم وكلمة المرور.' };
    }

    const latestUsers = loadAuthUsers();
    const targetNorm = normalizeAuthName(cleanName);
    const matchedUser = latestUsers.find((u) => u.nameNormalized === targetNorm);
    if (!matchedUser) {
      return {
        ok: false,
        error: 'لم يتم العثور على حساب بهذا الاسم. تأكد من الاسم أو أنشئ حساباً جديداً.',
      };
    }

    const valid = await verifyPasswordWithSalt(
      password,
      matchedUser.passwordSalt,
      matchedUser.passwordHash
    );
    if (!valid) {
      return {
        ok: false,
        error: 'كلمة المرور غير صحيحة. حاول مرة أخرى.',
      };
    }

    // Never trigger web search discovery on regular login
    setUsers(latestUsers);
    setDiscoveryNotice(null);
    setDiscoveryNoticeVariant(null);
    const nextSession: AuthSession = {
      mode: 'user',
      userId: matchedUser.id,
      loggedInAt: new Date().toISOString(),
    };
    saveAuthSession(nextSession);
    setSession(nextSession);
    return { ok: true, user: matchedUser };
  }, []);

  const enterGuestMode = useCallback(() => {
    // Guest Mode enters directly using legacy STORAGE_KEY with NO personalized name and NO web search
    setDiscoveryNotice(null);
    setDiscoveryNoticeVariant(null);
    const nextSession: AuthSession = {
      mode: 'guest',
      loggedInAt: new Date().toISOString(),
    };
    saveAuthSession(nextSession);
    setSession(nextSession);
  }, []);

  const logout = useCallback(() => {
    // Only clears the active session pointer; preserves ALL per-user and legacy/guest data
    setDiscoveryNotice(null);
    setDiscoveryNoticeVariant(null);
    saveAuthSession(null);
    setSession(null);
  }, []);

  const retryDiscoverSubjects = useCallback(
    async (options?: {
      preferredModel?: string;
    }): Promise<{ ok: boolean; subjects?: SubjectData[]; message: string; reason?: string }> => {
      if (!currentUser) {
        return {
          ok: false,
          reason: 'guest_mode',
          message: 'إعادة جلب المواد الرسمية متاحة للحسابات المسجّلة فقط.',
        };
      }

      // Always clear prior error notice and bypass subjectsInitialized on manual retry
      setDiscoveryNotice(null);
      setDiscoveryNoticeVariant(null);
      setIsDiscoveringSubjects(true);

      try {
        const discoveryRes = await discoverOfficialSubjectsFromApi({
          studySystem: currentUser.studySystem,
          customStudySystem: currentUser.customStudySystem,
          yearOfStudy: currentUser.yearOfStudy,
          preferredModel: options?.preferredModel,
        });

        if (!discoveryRes.ok || discoveryRes.subjects.length < 3) {
          const message =
            discoveryRes.error ||
            buildDiscoveryFallbackNotice(
              currentUser.studySystemLabel,
              currentUser.yearOfStudyLabel
            );
          setDiscoveryNotice(message);
          setDiscoveryNoticeVariant('warning');
          return {
            ok: false,
            reason: discoveryRes.reason || 'retry_failed',
            message,
          };
        }

        const mapped = mapDiscoveredSubjectsToSubjectData(discoveryRes.subjects);

        // Immediately persist updated subjects in the user's isolated localStorage key
        // WITHOUT wiping sources, OCR data, notes, progress, settings, or legacy guest data.
        const userStorageKey = getUserStateStorageKey(currentUser.id);
        try {
          const rawExisting = window.localStorage.getItem(userStorageKey);
          const parsedExisting = rawExisting
            ? (JSON.parse(rawExisting) as Partial<AppState>)
            : null;
          const nextState: AppState = {
            ...createUserInitialStateWithSubjects(mapped),
            ...(parsedExisting && typeof parsedExisting === 'object' ? parsedExisting : {}),
            subjects: mapped,
          };
          window.localStorage.setItem(userStorageKey, JSON.stringify(nextState));
        } catch {
          // Ignore quota errors gracefully; React state still updates immediately
        }

        const latestUsers = loadAuthUsers();
        const nowIso = new Date().toISOString();
        const updatedUsers = latestUsers.map((u) =>
          u.id === currentUser.id
            ? {
                ...u,
                subjectsInitialized: true,
                discoveredWithFallback: false,
                updatedAt: nowIso,
              }
            : u
        );
        saveAuthUsers(updatedUsers);
        setUsers(updatedUsers);

        const message =
          discoveryRes.source === 'preset'
            ? `تم تحميل القائمة الرسمية المعتمدة محلياً لنظام «${currentUser.studySystemLabel} · ${currentUser.yearOfStudyLabel}» (${mapped.length} مادة).`
            : discoveryRes.source === 'direct_ai'
              ? `تم تحميل ${mapped.length} مادة رسمية لنظام «${currentUser.studySystemLabel} · ${currentUser.yearOfStudyLabel}» بنجاح.`
              : `تم جلب ${mapped.length} مادة رسمية لنظام «${currentUser.studySystemLabel} · ${currentUser.yearOfStudyLabel}» بنجاح.`;
        setDiscoveryNotice(message);
        setDiscoveryNoticeVariant('success');
        return { ok: true, subjects: mapped, message };
      } catch (err) {
        const detail = err instanceof Error ? err.message : '';
        const message = `${buildDiscoveryFallbackNotice(
          currentUser.studySystemLabel,
          currentUser.yearOfStudyLabel
        )}${detail ? ` (${detail})` : ''}`;
        setDiscoveryNotice(message);
        setDiscoveryNoticeVariant('warning');
        return { ok: false, reason: 'unexpected_error', message };
      } finally {
        setIsDiscoveringSubjects(false);
      }
    },
    [currentUser]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      currentUser,
      isGuest,
      isAuthenticated,
      personalizedStudentName,
      activeStateStorageKey,
      isDiscoveringSubjects,
      discoveryNotice,
      discoveryNoticeVariant,
      needsSubjectRetry,
      clearDiscoveryNotice,
      signUp,
      login,
      enterGuestMode,
      logout,
      retryDiscoverSubjects,
    }),
    [
      session,
      currentUser,
      isGuest,
      isAuthenticated,
      personalizedStudentName,
      activeStateStorageKey,
      isDiscoveringSubjects,
      discoveryNotice,
      discoveryNoticeVariant,
      needsSubjectRetry,
      clearDiscoveryNotice,
      signUp,
      login,
      enterGuestMode,
      logout,
      retryDiscoverSubjects,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
