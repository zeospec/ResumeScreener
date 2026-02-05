/* ==========================================================================
   Resume Screener - Data Sync Service
   Syncs all data (roles, resumes, decisions) to Firebase RTDB
   ========================================================================== */

const DataSync = (function() {
    'use strict';

    let database = null;
    let userId = null;
    let syncEnabled = false;

    // Real-time listener references (so we can detach them)
    let rolesListenerRef = null;
    let resumesListenerRef = null;
    let rolesCallback = null;
    let resumesCallback = null;

    // Firebase write queue to limit concurrent connections
    let firebaseWriteQueue = Promise.resolve();
    const MAX_FIREBASE_CONCURRENT = 3;
    let activeFirebaseWrites = 0;

    // Queue Firebase write to prevent connection exhaustion
    function queueFirebaseWrite(writeFn) {
        return new Promise((resolve, reject) => {
            const executeWrite = async () => {
                // Wait for available slot
                while (activeFirebaseWrites >= MAX_FIREBASE_CONCURRENT) {
                    await new Promise(r => setTimeout(r, 100));
                }

                activeFirebaseWrites++;
                try {
                    const result = await writeFn();
                    resolve(result);
                } catch (error) {
                    reject(error);
                } finally {
                    activeFirebaseWrites--;
                }
            };

            firebaseWriteQueue = firebaseWriteQueue.then(executeWrite).catch(executeWrite);
        });
    }

    // Initialize data sync
    async function init() {
        if (!firebase || !firebase.database) {
            return false;
        }

        database = firebase.database();

        // Wait for auth
        return new Promise((resolve) => {
            const unsubscribe = firebase.auth().onAuthStateChanged((user) => {
                if (user) {
                    userId = user.uid;
                    syncEnabled = true;
                    unsubscribe();
                    resolve(true);
                }
            });
        });
    }

    // Save role to Firebase (user-specific, isolated per user)
    async function saveRole(role) {
        if (!syncEnabled || !userId) {
            return false;
        }

        try {
            await database.ref(`users/${userId}/roles/${role.id}`).set(role);
            return true;
        } catch (error) {
            return false;
        }
    }

    // Save resume to Firebase (user-specific, isolated per user)
    async function saveResume(resume) {
        if (!syncEnabled || !userId) {
            return false;
        }

        // Use queue to prevent connection exhaustion
        return queueFirebaseWrite(async () => {
            try {
                // Don't store raw text if it's too large (>100KB)
                const resumeToStore = { ...resume };
                if (resume.rawText && resume.rawText.length > 100000) {
                    // Store only first 100KB
                    resumeToStore.rawText = resume.rawText.substring(0, 100000) + '... [truncated]';
                }

                await database.ref(`users/${userId}/resumes/${resume.id}`).set(resumeToStore);
                return true;
            } catch (error) {
                return false;
            }
        });
    }

    // Delete role from Firebase (user-specific)
    async function deleteRole(roleId) {
        if (!syncEnabled || !userId) return false;

        try {
            await database.ref(`users/${userId}/roles/${roleId}`).remove();
            return true;
        } catch (error) {
            return false;
        }
    }

    // Delete resume from Firebase (user-specific)
    async function deleteResume(resumeId) {
        if (!syncEnabled || !userId) return false;

        try {
            await database.ref(`users/${userId}/resumes/${resumeId}`).remove();
            return true;
        } catch (error) {
            return false;
        }
    }

    // Attach real-time listeners for roles and resumes
    function attachListeners() {
        if (!syncEnabled || !userId || !database) {
            return false;
        }

        // Detach existing listeners first
        detachListeners();

        // Show sync indicator
        updateSyncStatus('active');

        // Roles listener
        rolesListenerRef = database.ref(`users/${userId}/roles`);
        rolesCallback = (snapshot) => {
            const roles = snapshot.val() || {};
            const rolesArray = Object.values(roles);

            // Show syncing indicator
            updateSyncStatus('syncing');

            // Update localStorage cache immediately
            if (window.Storage) {
                window.Storage.set('roles', rolesArray, { forceSync: true }).catch(err => {
                    updateSyncStatus('error');
                });
            }

            // Emit event so UI can refresh
            if (window.EventBus) {
                window.EventBus.emit('data:roles-updated', rolesArray);
            }
        };
        rolesListenerRef.on('value', rolesCallback);

        // Resumes listener
        resumesListenerRef = database.ref(`users/${userId}/resumes`);
        resumesCallback = (snapshot) => {
            const resumes = snapshot.val() || {};
            const resumesArray = Object.values(resumes);

            // Show syncing indicator
            updateSyncStatus('syncing');

            // Update localStorage cache immediately
            if (window.Storage) {
                window.Storage.set('resumes', resumesArray, { forceSync: true }).catch(err => {
                    updateSyncStatus('error');
                });
            }

            // Emit event so UI can refresh
            if (window.EventBus) {
                window.EventBus.emit('data:resumes-updated', resumesArray);
            }
        };
        resumesListenerRef.on('value', resumesCallback);

        return true;
    }

    // Detach real-time listeners (cleanup)
    function detachListeners() {
        if (rolesListenerRef && rolesCallback) {
            rolesListenerRef.off('value', rolesCallback);
        }

        if (resumesListenerRef && resumesCallback) {
            resumesListenerRef.off('value', resumesCallback);
        }

        rolesListenerRef = null;
        resumesListenerRef = null;
        rolesCallback = null;
        resumesCallback = null;

        // Hide sync indicator
        updateSyncStatus('inactive');
    }

    // Update sync status indicator in UI
    function updateSyncStatus(status) {
        const syncStatusEl = document.getElementById('syncStatus');
        if (!syncStatusEl) return;

        switch (status) {
            case 'active':
                syncStatusEl.style.display = 'flex';
                syncStatusEl.classList.remove('syncing', 'error');
                syncStatusEl.title = 'Real-time sync active';
                break;

            case 'syncing':
                syncStatusEl.style.display = 'flex';
                syncStatusEl.classList.add('syncing');
                syncStatusEl.classList.remove('error');
                syncStatusEl.title = 'Syncing changes...';
                // Auto-reset to active after 2 seconds
                setTimeout(() => updateSyncStatus('active'), 2000);
                break;

            case 'error':
                syncStatusEl.style.display = 'flex';
                syncStatusEl.classList.add('error');
                syncStatusEl.classList.remove('syncing');
                syncStatusEl.title = 'Sync error - check connection';
                break;

            case 'inactive':
            default:
                syncStatusEl.style.display = 'none';
                syncStatusEl.classList.remove('syncing', 'error');
                break;
        }
    }

    // Load all roles from Firebase (user-specific, primary source of truth)
    // NOTE: Use attachListeners() for real-time sync instead of this one-time load
    async function loadRoles() {
        if (!syncEnabled || !userId) return [];

        try {
            const snapshot = await database.ref(`users/${userId}/roles`).once('value');
            const roles = snapshot.val() || {};
            return Object.values(roles);
        } catch (error) {
            return [];
        }
    }

    // Load all resumes from Firebase (user-specific, primary source of truth)
    // NOTE: Use attachListeners() for real-time sync instead of this one-time load
    async function loadResumes() {
        if (!syncEnabled || !userId) return [];

        try {
            const snapshot = await database.ref(`users/${userId}/resumes`).once('value');
            const resumes = snapshot.val() || {};
            return Object.values(resumes);
        } catch (error) {
            return [];
        }
    }

    // Update resume evaluation/decision (user-specific)
    async function updateResumeEvaluation(resumeId, roleId, evaluation) {
        if (!syncEnabled || !userId) return false;

        try {
            await database.ref(`users/${userId}/resumes/${resumeId}/evaluations/${roleId}`).set(evaluation);
            return true;
        } catch (error) {
            return false;
        }
    }

    // Sync all data from localStorage to Firebase (migration helper - migrates to shared storage)
    async function migrateLocalStorageToFirebase() {
        if (!syncEnabled) {
            return false;
        }

        try {
            // Migrate roles to shared storage
            // Try Storage module first (prefixed), then fallback to unprefixed for old data
            let roles = [];
            if (window.Storage) {
                roles = window.Storage.get('roles', []);
            }
            // Fallback to unprefixed for backward compatibility
            if (roles.length === 0) {
                const rolesJson = localStorage.getItem('roles');
                if (rolesJson) {
                    roles = JSON.parse(rolesJson);
                }
            }

            if (roles.length > 0) {
                for (const role of roles) {
                    await saveRole(role);
                }
            }

            // Migrate resumes to shared storage
            let resumes = [];
            if (window.Storage) {
                resumes = window.Storage.get('resumes', []);
            }
            // Fallback to unprefixed for backward compatibility
            if (resumes.length === 0) {
                const resumesJson = localStorage.getItem('resumes');
                if (resumesJson) {
                    resumes = JSON.parse(resumesJson);
                }
            }

            if (resumes.length > 0) {
                for (const resume of resumes) {
                    await saveResume(resume);
                }
            }

            return true;
        } catch (error) {
            return false;
        }
    }

    // Clear all shared data (WARNING: affects ALL users!)
    async function clearAllData() {
        if (!syncEnabled) return false;

        try {
            await database.ref(`shared/roles`).remove();
            await database.ref(`shared/resumes`).remove();
            return true;
        } catch (error) {
            return false;
        }
    }

    // Public API
    return {
        init,
        saveRole,
        saveResume,
        deleteRole,
        deleteResume,
        loadRoles,
        loadResumes,
        updateResumeEvaluation,
        migrateLocalStorageToFirebase,
        clearAllData,
        attachListeners,      // NEW: Start real-time sync
        detachListeners,      // NEW: Stop real-time sync
        isEnabled: () => syncEnabled
    };
})();

// Make DataSync available globally
window.DataSync = DataSync;
