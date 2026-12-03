import React, { createContext, useContext, useState, useEffect, ReactNode, useMemo, useCallback, useRef } from 'react';
import {
    Settings,
    MergeState,
    OcrBlock,
    COLOR_THEMES,
    ServerSettingsData,
    DictPopupState,
    OcrStatus,
    DialogState,
    YomitanLanguage,
} from '@/Manatan/types';
import { useLocation } from 'react-router-dom';
import {
    AuthCredentials,
    ChapterStatus,
    buildChapterBaseUrl,
    checkChapterStatus,
    preprocessChapter,
    deleteChapterOcr as deleteChapterOcrRequest,
} from '@/Manatan/utils/api';
import { requestManager } from '@/lib/requests/RequestManager';
import { AppStorage } from '@/lib/storage/AppStorage.ts';
import { profileStore } from '@/Manatan/services/profileStore';
import {
    createDefaultRegistry,
    createInFlightSaveGate,
    getSettingsWithDefaults,
    ProfileRecord,
    ProfileRegistry,
    SetupWizardError,
    SetupWizardLanguageInput,
    shouldCommitSavedRegistry,
} from '@/Manatan/services/profileStoreLogic';

interface OCRContextType {
    settings: Settings;
    setSettings: React.Dispatch<React.SetStateAction<Settings>>;
    serverSettings: ServerSettingsData | null;
    // Settings Profiles
    profiles: ProfileRecord[];
    activeProfileId: string;
    isSwitchingProfile: boolean;
    switchProfile: (profileId: string) => Promise<void>;
    createProfile: (input: { name: string; language: YomitanLanguage }) => Promise<ProfileRecord>;
    duplicateProfile: (sourceProfileId: string, newName: string) => Promise<ProfileRecord>;
    renameProfile: (profileId: string, newName: string) => Promise<void>;
    deleteProfile: (profileId: string) => Promise<void>;
    selectOrCreateProfileForLanguage: (language: YomitanLanguage) => Promise<ProfileRecord>;
    applySetupWizardLanguage: (
        input: SetupWizardLanguageInput,
    ) => Promise<{ created: boolean; installedDictionary: boolean }>;
    registerBeforeProfileTransition: (hook: () => Promise<void>) => () => void;
    syncActiveProfileDictionaries: () => Promise<void>;
    // Settings UI State
    isSettingsOpen: boolean;
    openSettings: () => void;
    closeSettings: () => void;
    isSetupOpen: boolean;
    openSetup: () => void;
    closeSetup: () => void;

    ocrCache: Map<string, OcrBlock[]>;
    updateOcrData: (imgSrc: string, data: OcrBlock[]) => void;
    ocrStatusMap: Map<string, OcrStatus>;
    setOcrStatus: (imgSrc: string, status: OcrStatus) => void;    

    chapterOcrStatusMap: Map<string, ChapterStatus>;
    refreshChapterOcrStatus: (chapterPath: string) => Promise<ChapterStatus>;
    startChapterOcr: (chapterPath: string) => Promise<void>;
    deleteChapterOcr: (chapterPath: string, deleteData?: boolean) => Promise<void>;

    mergeAnchor: MergeState;
    setMergeAnchor: React.Dispatch<React.SetStateAction<MergeState>>;
    activeImageSrc: string | null;
    setActiveImageSrc: React.Dispatch<React.SetStateAction<string | null>>;
    
    // Dictionary State
    dictPopup: DictPopupState;
    setDictPopup: React.Dispatch<React.SetStateAction<DictPopupState>>;

    // Popup Interaction Helpers
    notifyPopupClosed: () => void;
    wasPopupClosedRecently: () => boolean;

    // Global Dialog State
    dialogState: DialogState;
    showDialog: (config: Partial<DialogState>) => void;
    closeDialog: () => void;
    showConfirm: (title: string, message: React.ReactNode, onConfirm: () => void) => void;
    showAlert: (title: string, message: React.ReactNode) => void;
    showProgress: (message: string) => void;

    debugLog: string[];
    addLog: (msg: string) => void;
}

const OCRContext = createContext<OCRContextType | undefined>(undefined);

const LEGACY_MANATAN_SETTINGS_KEY = 'mangatan_settings_v3';

const readLegacyManatanSettings = (): Partial<Settings> | null => {
    try {
        const saved = AppStorage.local.getItem(LEGACY_MANATAN_SETTINGS_KEY);
        if (!saved) {
            return null;
        }

        return JSON.parse(saved);
    } catch (error) {
        console.error('Failed to load legacy Manatan settings', error);
        return null;
    }
};

export const OCRProvider = ({ children }: { children: ReactNode }) => {
    const location = useLocation();
    const { data: serverSettingsData } = requestManager.useGetServerSettings();
    const serverSettings: ServerSettingsData | null = serverSettingsData?.settings || null;

    const [settings, setSettings] = useState<Settings>(() => getSettingsWithDefaults(readLegacyManatanSettings()));
    const [profileRegistry, setProfileRegistry] = useState<ProfileRegistry>(() =>
        createDefaultRegistry(settings.yomitanLanguage, Date.now()),
    );
    const [isSwitchingProfile, setIsSwitchingProfile] = useState<boolean>(false);
    const profileRegistryRef = useRef<ProfileRegistry>(profileRegistry);
    const settingsRef = useRef<Settings>(settings);
    const isSwitchingProfileRef = useRef<boolean>(false);
    const saveGateRef = useRef(createInFlightSaveGate());
    const pendingSettingsSaveRef = useRef<{ registry: ProfileRegistry; settings: Settings } | null>(null);
    const beforeTransitionHooksRef = useRef<Set<() => Promise<void>>>(new Set());
    const lastCommittedSettingsRef = useRef<Settings | null>(null);
    const hasHydratedServerSettingsRef = useRef(false);
    const saveServerSettingsTimeoutRef = useRef<number | undefined>(undefined);

    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const openSettings = useCallback(() => setIsSettingsOpen(true), []);
    const closeSettings = useCallback(() => setIsSettingsOpen(false), []);

    const [isSetupOpen, setIsSetupOpen] = useState(() => {
        try {
            return !AppStorage.local.getItem('manatan_setup_complete_v1');
        } catch (e) {
            console.error('Failed to read setup flag', e);
            return false;
        }
    });
    const openSetup = useCallback(() => setIsSetupOpen(true), []);
    const closeSetup = useCallback(() => setIsSetupOpen(false), []);

    const [ocrCache, setOcrCache] = useState<Map<string, OcrBlock[]>>(new Map());
    const [ocrStatusMap, setOcrStatusMap] = useState<Map<string, OcrStatus>>(new Map());    
    const [chapterOcrStatusMap, setChapterOcrStatusMap] = useState<Map<string, ChapterStatus>>(new Map());

    const chapterPollTimeoutsRef = useRef<Map<string, number>>(new Map());
    const chapterPollInFlightRef = useRef<Set<string>>(new Set());
    const chapterStartingUntilRef = useRef<Map<string, number>>(new Map());
    const prevPathnameRef = useRef<string>('');

    const stopChapterPolling = useCallback((chapterPath: string) => {
        const timeout = chapterPollTimeoutsRef.current.get(chapterPath);
        if (timeout != null) {
            clearTimeout(timeout);
            chapterPollTimeoutsRef.current.delete(chapterPath);
        }
    }, []);

    const stopAllChapterPolling = useCallback(() => {
        chapterPollTimeoutsRef.current.forEach((timeout) => {
            clearTimeout(timeout);
        });
        chapterPollTimeoutsRef.current.clear();
        chapterPollInFlightRef.current.clear();
        chapterStartingUntilRef.current.clear();
    }, []);

    const creds = useMemo<AuthCredentials | undefined>(() => {
        if (!serverSettings?.authUsername) return undefined;
        return {
            user: serverSettings.authUsername,
            pass: serverSettings.authPassword,
        };
    }, [serverSettings?.authPassword, serverSettings?.authUsername]);
    const [mergeAnchor, setMergeAnchor] = useState<MergeState>(null);
    const [activeImageSrc, setActiveImageSrc] = useState<string | null>(null);
    const [debugLog, setDebugLog] = useState<string[]>([]);

    const [dictPopup, setDictPopup] = useState<DictPopupState>({
        visible: false, x: 0, y: 0, results: [], isLoading: false, systemLoading: false
    });

    // --- POPUP COORDINATION ---
    const lastPopupCloseRef = useRef<number>(0);

    const notifyPopupClosed = useCallback(() => {
        lastPopupCloseRef.current = Date.now();
    }, []);

    const wasPopupClosedRecently = useCallback(() => {
        return Date.now() - lastPopupCloseRef.current < 1000;
    }, []);

    const [dialogState, setDialogState] = useState<DialogState>({
        isOpen: false, type: 'alert', message: ''
    });

    const addLog = useCallback((msg: string) => {
        if (!settings.debugMode) return;
        const entry = `[${new Date().toLocaleTimeString()}] ${msg}`;
        setDebugLog((prev) => [...prev.slice(-99), entry]);
        console.log(`[OCR] ${entry}`);
    }, [settings.debugMode]);

    const updateOcrData = useCallback((imgSrc: string, data: OcrBlock[]) => {
        setOcrCache((prev) => new Map(prev).set(imgSrc, data));
    }, []);

    const setOcrStatus = useCallback((imgSrc: string, status: OcrStatus) => {
         setOcrStatusMap((prev) => new Map(prev).set(imgSrc, status));
    }, []);

    const refreshChapterOcrStatus = useCallback(
        async (chapterPath: string): Promise<ChapterStatus> => {
            const baseUrl = buildChapterBaseUrl(chapterPath);
            const res = await checkChapterStatus(baseUrl, creds, settings.yomitanLanguage);
            setChapterOcrStatusMap((prev) => new Map(prev).set(chapterPath, res));
            return res;
        },
        [creds, settings.yomitanLanguage],
    );

    const scheduleChapterPoll = useCallback(
        (chapterPath: string, fn: () => void, delayMs: number) => {
            stopChapterPolling(chapterPath);
            const timeout = window.setTimeout(fn, delayMs);
            chapterPollTimeoutsRef.current.set(chapterPath, timeout);
        },
        [stopChapterPolling],
    );

    const pollChapterUntilDone = useCallback(
        async (chapterPath: string) => {
            if (chapterPollInFlightRef.current.has(chapterPath)) {
                scheduleChapterPoll(chapterPath, () => {
                    void pollChapterUntilDone(chapterPath);
                }, 250);
                return;
            }

            chapterPollInFlightRef.current.add(chapterPath);
            try {
                const res = await refreshChapterOcrStatus(chapterPath);
                if (res.status === 'processed') {
                    stopChapterPolling(chapterPath);
                    chapterStartingUntilRef.current.delete(chapterPath);
                    return;
                }

                const now = Date.now();
                const startingUntil = chapterStartingUntilRef.current.get(chapterPath) ?? 0;
                const shouldKeepPolling = res.status === 'processing' || (startingUntil > 0 && now < startingUntil);

                if (shouldKeepPolling) {
                    scheduleChapterPoll(chapterPath, () => {
                        void pollChapterUntilDone(chapterPath);
                    }, 500);
                } else {
                    stopChapterPolling(chapterPath);
                    chapterStartingUntilRef.current.delete(chapterPath);
                }
            } finally {
                chapterPollInFlightRef.current.delete(chapterPath);
            }
        },
        [refreshChapterOcrStatus, scheduleChapterPoll, stopChapterPolling],
    );

    const startChapterOcr = useCallback(
        async (chapterPath: string) => {
            // Give immediate UI feedback and keep polling briefly even if the server still reports idle.
            chapterStartingUntilRef.current.set(chapterPath, Date.now() + 10_000);
            setChapterOcrStatusMap((prev) => {
                const next = new Map(prev);
                const existing = next.get(chapterPath);
                const optimisticTotal = (() => {
                    if (!existing) return 0;
                    if (existing.status === 'processing') return existing.total;
                    if (existing.status === 'idle') return existing.total;
                    return 0;
                })();
                next.set(chapterPath, { status: 'processing', progress: 0, total: optimisticTotal });
                return next;
            });

            void pollChapterUntilDone(chapterPath);

            const baseUrl = buildChapterBaseUrl(chapterPath);
            const current = await checkChapterStatus(baseUrl, creds, settings.yomitanLanguage);
            setChapterOcrStatusMap((prev) => new Map(prev).set(chapterPath, current));

            if (current.status === 'processed') {
                stopChapterPolling(chapterPath);
                chapterStartingUntilRef.current.delete(chapterPath);
                return;
            }

            if (current.status === 'processing') {
                // Job already running, polling will pick it up.
                return;
            }

            try {
                await preprocessChapter(baseUrl, chapterPath, creds, settings.yomitanLanguage);
            } catch (err) {
                // If enqueue failed, reset status to idle snapshot.
                console.error(err);
                chapterStartingUntilRef.current.delete(chapterPath);
                stopChapterPolling(chapterPath);
                setChapterOcrStatusMap((prev) => new Map(prev).set(chapterPath, current));
            }
        },
        [creds, pollChapterUntilDone, settings.yomitanLanguage, stopChapterPolling],
    );

    const deleteChapterOcr = useCallback(
        async (chapterPath: string, deleteData: boolean = true) => {
            stopChapterPolling(chapterPath);
            chapterStartingUntilRef.current.delete(chapterPath);

            const baseUrl = buildChapterBaseUrl(chapterPath);
            await deleteChapterOcrRequest(baseUrl, creds, settings.yomitanLanguage, deleteData);

            setChapterOcrStatusMap((prev) => {
                const next = new Map(prev);
                next.set(chapterPath, { status: 'idle', cached: 0, total: 0 });
                return next;
            });
        },
        [creds, settings.yomitanLanguage, stopChapterPolling],
    );

    // --- Dialog Helpers ---
    
    const showDialog = useCallback((config: Partial<DialogState>) => {
        setDialogState(prev => ({ 
            ...prev, 
            isOpen: true, 
            onConfirm: undefined, 
            onCancel: undefined,
            ...({ confirmText: undefined, cancelText: undefined, extraAction: undefined } as any),
            ...config 
        }));
    }, []);

    const closeDialog = useCallback(() => {
        setDialogState(prev => ({ ...prev, isOpen: false }));
    }, []);

    const showConfirm = useCallback((title: string, message: React.ReactNode, onConfirm: () => void) => {
        showDialog({ type: 'confirm', title, message, onConfirm });
    }, [showDialog]);

    const showAlert = useCallback((title: string, message: React.ReactNode) => {
        showDialog({ type: 'alert', title, message });
    }, [showDialog]);

    const showProgress = useCallback((message: string) => {
        showDialog({ type: 'progress', title: 'Processing', message });
    }, [showDialog]);

    const enqueueSettingsSave = useCallback((startingRegistry: ProfileRegistry, settingsToSave: Settings) => {
        saveGateRef.current.enqueue(() =>
            profileStore
                .saveActiveProfileSettings(startingRegistry, settingsToSave)
                .then((updatedRegistry) => {
                    if (shouldCommitSavedRegistry(startingRegistry, profileRegistryRef.current, updatedRegistry)) {
                        profileRegistryRef.current = updatedRegistry;
                        setProfileRegistry(updatedRegistry);
                    }
                })
                .catch((error) => {
                    console.error('[Manatan Settings] Failed to persist settings to server metadata:', error);
                }),
        );
    }, []);

    const flushPendingSettingsSave = useCallback(() => {
        if (saveServerSettingsTimeoutRef.current !== undefined) {
            window.clearTimeout(saveServerSettingsTimeoutRef.current);
            saveServerSettingsTimeoutRef.current = undefined;
        }
        const pending = pendingSettingsSaveRef.current;
        if (pending) {
            pendingSettingsSaveRef.current = null;
            enqueueSettingsSave(pending.registry, pending.settings);
        }
    }, [enqueueSettingsSave]);

    const registerBeforeProfileTransition = useCallback((hook: () => Promise<void>) => {
        beforeTransitionHooksRef.current.add(hook);
        return () => {
            beforeTransitionHooksRef.current.delete(hook);
        };
    }, []);

    const commitProfileResult = useCallback((nextRegistry: ProfileRegistry, nextSettings: Settings) => {
        profileRegistryRef.current = nextRegistry;
        settingsRef.current = nextSettings;
        lastCommittedSettingsRef.current = nextSettings;
        setProfileRegistry(nextRegistry);
        setSettings(nextSettings);
    }, []);

    const runProfileTransition = useCallback(
        async <T,>(action: () => Promise<T>): Promise<T> => {
            if (isSwitchingProfileRef.current) {
                throw new Error('Another profile operation is already in progress.');
            }
            flushPendingSettingsSave();
            isSwitchingProfileRef.current = true;
            setIsSwitchingProfile(true);
            try {
                const hooks = Array.from(beforeTransitionHooksRef.current);
                if (hooks.length > 0) {
                    await Promise.all(hooks.map((hook) => hook().catch(() => undefined)));
                }
                await saveGateRef.current.waitForIdle();
                return await action();
            } finally {
                isSwitchingProfileRef.current = false;
                setIsSwitchingProfile(false);
            }
        },
        [flushPendingSettingsSave],
    );

    const switchProfile = useCallback(
        async (profileId: string): Promise<void> => {
            await runProfileTransition(async () => {
                const result = await profileStore.switchProfile(
                    profileRegistryRef.current,
                    settingsRef.current,
                    profileId,
                );
                commitProfileResult(result.registry, result.settings);
            });
        },
        [commitProfileResult, runProfileTransition],
    );

    const createProfile = useCallback(
        async (input: { name: string; language: YomitanLanguage }): Promise<ProfileRecord> =>
            runProfileTransition(async () => {
                const result = await profileStore.createProfile(profileRegistryRef.current, settingsRef.current, {
                    name: input.name,
                    language: input.language,
                    switchToNew: true,
                });
                commitProfileResult(result.registry, result.settings);
                return result.profile;
            }),
        [commitProfileResult, runProfileTransition],
    );

    const duplicateProfile = useCallback(
        async (sourceProfileId: string, newName: string): Promise<ProfileRecord> =>
            runProfileTransition(async () => {
                const result = await profileStore.duplicateProfile(
                    profileRegistryRef.current,
                    settingsRef.current,
                    sourceProfileId,
                    newName,
                    true,
                );
                commitProfileResult(result.registry, result.settings);
                return result.profile;
            }),
        [commitProfileResult, runProfileTransition],
    );

    const renameProfile = useCallback(
        async (profileId: string, newName: string): Promise<void> => {
            await runProfileTransition(async () => {
                const updatedRegistry = await profileStore.renameProfile(
                    profileRegistryRef.current,
                    profileId,
                    newName,
                );
                profileRegistryRef.current = updatedRegistry;
                setProfileRegistry(updatedRegistry);
            });
        },
        [runProfileTransition],
    );

    const deleteProfile = useCallback(
        async (profileId: string): Promise<void> => {
            await runProfileTransition(async () => {
                const result = await profileStore.deleteProfile(
                    profileRegistryRef.current,
                    settingsRef.current,
                    profileId,
                );
                commitProfileResult(result.registry, result.settings);
            });
        },
        [commitProfileResult, runProfileTransition],
    );

    const selectOrCreateProfileForLanguage = useCallback(
        async (language: YomitanLanguage): Promise<ProfileRecord> =>
            runProfileTransition(async () => {
                const result = await profileStore.selectOrCreateProfileForLanguage(
                    profileRegistryRef.current,
                    settingsRef.current,
                    language,
                );
                commitProfileResult(result.registry, result.settings);
                return result.profile;
            }),
        [commitProfileResult, runProfileTransition],
    );

    const applySetupWizardLanguage = useCallback(
        async (input: SetupWizardLanguageInput): Promise<{ created: boolean; installedDictionary: boolean }> =>
            runProfileTransition(async () => {
                try {
                    const result = await profileStore.applySetupWizardLanguage(
                        profileRegistryRef.current,
                        settingsRef.current,
                        input,
                    );
                    commitProfileResult(result.registry, result.settings);
                    return {
                        created: result.created,
                        installedDictionary: result.installedDictionary,
                    };
                } catch (error) {
                    if (error instanceof SetupWizardError && error.needsRehydrate) {
                        try {
                            const rehydrated = await profileStore.hydrate(readLegacyManatanSettings());
                            commitProfileResult(rehydrated.registry, rehydrated.settings);
                        } catch {
                            // Best-effort rehydration so UI stays aligned with server state.
                        }
                    }
                    throw error;
                }
            }),
        [commitProfileResult, runProfileTransition],
    );

    const syncActiveProfileDictionaries = useCallback(async (): Promise<void> => {
        try {
            await profileStore.snapshotActiveProfileDictionaries(profileRegistryRef.current);
        } catch {
            // Best-effort snapshot; dictionary state will also be captured on profile switch.
        }
    }, []);

    useEffect(() => {
        let cancelled = false;

        const loadSettingsFromServer = async () => {
            const legacySettings = readLegacyManatanSettings();
            try {
                const result = await profileStore.hydrate(legacySettings);
                if (cancelled) {
                    return;
                }

                commitProfileResult(result.registry, result.settings);
            } catch (error) {
                console.error('[Manatan Settings] Failed to load server settings metadata:', error);
            } finally {
                if (!cancelled) {
                    hasHydratedServerSettingsRef.current = true;
                }
            }
        };

        void loadSettingsFromServer();

        return () => {
            cancelled = true;
        };
    }, [commitProfileResult]);

    useEffect(() => {
        settingsRef.current = settings;
        if (!hasHydratedServerSettingsRef.current || isSwitchingProfileRef.current) {
            return;
        }

        if (lastCommittedSettingsRef.current === settings) {
            lastCommittedSettingsRef.current = null;
            return;
        }

        if (saveServerSettingsTimeoutRef.current !== undefined) {
            window.clearTimeout(saveServerSettingsTimeoutRef.current);
        }

        pendingSettingsSaveRef.current = {
            registry: profileRegistryRef.current,
            settings,
        };

        saveServerSettingsTimeoutRef.current = window.setTimeout(() => {
            saveServerSettingsTimeoutRef.current = undefined;
            const pending = pendingSettingsSaveRef.current;
            if (pending) {
                pendingSettingsSaveRef.current = null;
                enqueueSettingsSave(pending.registry, pending.settings);
            }
        }, 300);

        return () => {
            if (saveServerSettingsTimeoutRef.current !== undefined) {
                window.clearTimeout(saveServerSettingsTimeoutRef.current);
            }
        };
    }, [enqueueSettingsSave, settings]);

    useEffect(() => {
        const theme = COLOR_THEMES[settings.colorTheme] || COLOR_THEMES.blue;
        document.documentElement.style.setProperty('--ocr-accent', theme.accent);

        // Updated Dark Mode Logic to use Theme instead of Brightness
        if (settings.colorTheme === 'dark') {
            document.documentElement.style.setProperty('--ocr-bg', '#1a1d21');
            document.documentElement.style.setProperty('--ocr-text-color', '#eaeaea');
        } else {
            document.documentElement.style.setProperty('--ocr-bg', '#ffffff');
            document.documentElement.style.setProperty('--ocr-text-color', '#000000');
        }

        document.documentElement.style.setProperty('--ocr-opacity', settings.dimmedOpacity.toString());
        document.documentElement.style.setProperty('--ocr-scale', settings.focusScaleMultiplier.toString());

        if (settings.mobileMode) document.body.classList.add('mobile-mode');
        else document.body.classList.remove('mobile-mode');
    }, [settings]);

    useEffect(() => {
        // OCR cache keys are language-scoped; invalidate chapter statuses when language changes.
        setChapterOcrStatusMap(new Map());
        stopAllChapterPolling();
    }, [settings.yomitanLanguage, stopAllChapterPolling]);

    useEffect(() => {
        const prevPathname = prevPathnameRef.current;
        const nextPathname = location.pathname;
        prevPathnameRef.current = nextPathname;

        // When leaving the reader, chapter OCR statuses become stale because pages may have been
        // OCR'd on-demand. Invalidate that manga's chapter statuses so the manga page re-fetches.
        const prevReaderMatch = prevPathname.match(/^\/manga\/(\d+)\/chapter\//);
        const nextIsReader = /^\/manga\/\d+\/chapter\//.test(nextPathname);
        if (prevReaderMatch && !nextIsReader) {
            const mangaId = prevReaderMatch[1];
            const prefix = `/manga/${mangaId}/chapter/`;
            setChapterOcrStatusMap((prev) => {
                const next = new Map(prev);
                Array.from(next.keys()).forEach((key) => {
                    if (key.startsWith(prefix)) next.delete(key);
                });
                return next;
            });
        }
    }, [location.pathname]);

    const contextValue = useMemo(
        () => ({
            settings,
            setSettings,
            serverSettings,
            profiles: profileRegistry.profiles,
            activeProfileId: profileRegistry.activeProfileId,
            isSwitchingProfile,
            switchProfile,
            createProfile,
            duplicateProfile,
            renameProfile,
            deleteProfile,
            selectOrCreateProfileForLanguage,
            applySetupWizardLanguage,
            registerBeforeProfileTransition,
            syncActiveProfileDictionaries,
            isSettingsOpen, openSettings, closeSettings,
            isSetupOpen, openSetup, closeSetup,
            ocrCache, updateOcrData, ocrStatusMap, setOcrStatus,
            chapterOcrStatusMap, refreshChapterOcrStatus, startChapterOcr, deleteChapterOcr,
            mergeAnchor, setMergeAnchor, activeImageSrc, setActiveImageSrc,
            dictPopup, setDictPopup, notifyPopupClosed, wasPopupClosedRecently,
            debugLog, addLog,
            dialogState, showDialog, closeDialog, showConfirm, showAlert, showProgress
        }),
        [
            settings,
            serverSettings,
            profileRegistry.profiles,
            profileRegistry.activeProfileId,
            isSwitchingProfile,
            switchProfile,
            createProfile,
            duplicateProfile,
            renameProfile,
            deleteProfile,
            selectOrCreateProfileForLanguage,
            applySetupWizardLanguage,
            registerBeforeProfileTransition,
            syncActiveProfileDictionaries,
            isSettingsOpen, openSettings, closeSettings,
            isSetupOpen, openSetup, closeSetup,
            ocrCache, updateOcrData, ocrStatusMap, setOcrStatus,
            chapterOcrStatusMap, refreshChapterOcrStatus, startChapterOcr, deleteChapterOcr,
            mergeAnchor, activeImageSrc, dictPopup, notifyPopupClosed, wasPopupClosedRecently,
            debugLog, addLog,
            dialogState, showDialog, closeDialog, showConfirm, showAlert, showProgress
        ],
    );

    return <OCRContext.Provider value={contextValue}>{children}</OCRContext.Provider>;
};

export const useOCR = () => {
    const context = useContext(OCRContext);
    if (!context) throw new Error('useOCR must be used within OCRProvider');
    return context;
};
