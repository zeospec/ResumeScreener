/* ==========================================================================
   Resume Screener - Authentication Service
   Firebase Authentication for user login (no signup UI)
   ========================================================================== */

const AuthService = (function() {
    'use strict';

    let currentUser = null;
    let auth = null;

    // Initialize authentication
    function init() {
        if (!firebase || !firebase.auth) {
            return false;
        }

        auth = firebase.auth();

        // Listen for auth state changes
        auth.onAuthStateChanged(handleAuthStateChange);

        return true;
    }

    // Handle auth state changes
    async function handleAuthStateChange(user) {
        currentUser = user;

        if (user) {
            // Initialize app with user data FIRST
            await initializeUserData();

            // Hide login screen, show app
            document.getElementById('loginScreen')?.classList.add('hidden');
            document.getElementById('appContainer')?.classList.remove('hidden');

            // Initialize the app (this will set up UI modules and show dashboard)
            if (window.App && typeof window.App.init === 'function') {
                window.App.init();
            }
        } else {
            // NEW: Detach real-time listeners when user logs out
            if (window.DataSync && typeof window.DataSync.detachListeners === 'function') {
                window.DataSync.detachListeners();
            }

            // Show login screen, hide app
            document.getElementById('loginScreen')?.classList.remove('hidden');
            document.getElementById('appContainer')?.classList.add('hidden');

            // Reset login form state
            const loginBtn = document.getElementById('loginBtn');
            const loginError = document.getElementById('loginError');
            if (loginBtn) {
                loginBtn.disabled = false;
                loginBtn.textContent = 'Sign In';
            }
            if (loginError) {
                loginError.classList.add('hidden');
                loginError.textContent = '';
            }
        }
    }

    // Initialize user data from Firebase (shared data model)
    async function initializeUserData() {
        if (!currentUser) {
            return;
        }

        try {
            // Load shared roles and resumes from Firebase
            const database = firebase.database();

            if (!database) {
                throw new Error('Firebase database not initialized');
            }

            // Load user-specific roles (PRIMARY SOURCE OF TRUTH)
            const rolesSnapshot = await database.ref(`users/${currentUser.uid}/roles`).once('value');
            const roles = rolesSnapshot.val() || {};

            // Load user-specific resumes (PRIMARY SOURCE OF TRUTH)
            const resumesSnapshot = await database.ref(`users/${currentUser.uid}/resumes`).once('value');
            const resumes = resumesSnapshot.val() || {};

            // Cache Firebase data in localStorage (Firebase is PRIMARY SOURCE OF TRUTH)
            // localStorage is used as a local cache for faster reads, but Firebase always wins on conflicts
            const rolesArray = Object.values(roles);
            const resumesArray = Object.values(resumes);

            // CRITICAL: Firebase is the source of truth - localStorage is just a cache
            // We always load from Firebase first, then cache locally for performance
            if (window.Storage) {
                await window.Storage.set('roles', rolesArray, { forceSync: true });
                await window.Storage.set('resumes', resumesArray, { forceSync: true });

                // VERIFY DATA IS READABLE
                const verifyRoles = window.Storage.get('roles', []);
                const verifyResumes = window.Storage.get('resumes', []);

                if (verifyRoles.length !== rolesArray.length || verifyResumes.length !== resumesArray.length) {
                    throw new Error('Cache sync verification failed');
                }
            } else {
                // Fallback to direct localStorage (should not happen)
                localStorage.setItem('roles', JSON.stringify(rolesArray));
                localStorage.setItem('resumes', JSON.stringify(resumesArray));
            }

            // Store user ID for future use (no prefix needed for this)
            localStorage.setItem('firebase_user_id', currentUser.uid);

            // NEW: Attach real-time listeners for automatic sync across devices
            if (window.DataSync && typeof window.DataSync.attachListeners === 'function') {
                window.DataSync.attachListeners();
            }
        } catch (error) {
            // Show user-facing error
            alert('Failed to load data from cloud. Please check your internet connection and try again.\n\nError: ' + error.message);
        }
    }

    // Login with email and password
    async function login(email, password) {
        try {
            const userCredential = await auth.signInWithEmailAndPassword(email, password);
            return { success: true, user: userCredential.user };
        } catch (error) {
            return {
                success: false,
                error: getErrorMessage(error.code)
            };
        }
    }

    // Logout
    async function logout() {
        try {
            // NEW: Detach real-time listeners before logout
            if (window.DataSync && typeof window.DataSync.detachListeners === 'function') {
                window.DataSync.detachListeners();
            }

            await auth.signOut();

            // Clear localStorage
            localStorage.clear();

            return { success: true };
        } catch (error) {
            return {
                success: false,
                error: 'Failed to logout'
            };
        }
    }

    // Get user-friendly error messages
    function getErrorMessage(errorCode) {
        const errorMessages = {
            'auth/invalid-email': 'Invalid email address',
            'auth/user-disabled': 'This account has been disabled',
            'auth/user-not-found': 'No account found with this email',
            'auth/wrong-password': 'Incorrect password',
            'auth/too-many-requests': 'Too many failed attempts. Please try again later',
            'auth/network-request-failed': 'Network error. Please check your connection'
        };

        return errorMessages[errorCode] || 'Authentication failed. Please try again.';
    }

    // Check if user is authenticated
    function isAuthenticated() {
        return currentUser !== null;
    }

    // Get current user
    function getCurrentUser() {
        return currentUser;
    }

    // Get current user ID
    function getCurrentUserId() {
        return currentUser?.uid || null;
    }

    // Public API
    return {
        init,
        login,
        logout,
        isAuthenticated,
        getCurrentUser,
        getCurrentUserId
    };
})();

// Make AuthService available globally
window.AuthService = AuthService;
