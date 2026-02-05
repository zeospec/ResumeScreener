/* ==========================================================================
   Resume Screener - Storage Module
   LocalStorage wrapper with namespacing and caching
   ========================================================================== */

const Storage = (function() {
    'use strict';

    const PREFIX = Config.STORAGE_PREFIX;

    // In-memory cache with versioning for performance
    const cache = {
        resumes: null,
        roles: null,
        resumesVersion: 0,
        rolesVersion: 0,
        other: new Map() // For other keys
    };

    // Write queue to prevent race conditions on concurrent writes
    let writeQueue = Promise.resolve();
    const pendingWrites = new Map();

    // Write lock for critical sections (resumes, roles) to prevent race conditions
    const writeLocks = new Map(); // key -> Promise

    // Generate prefixed key
    function getKey(key) {
        return PREFIX + key;
    }

    // Get item from storage with version-aware caching
    function get(key, defaultValue = null) {
        const prefixedKey = getKey(key);
        const cacheKey = key; // Use unprefixed for cache lookup

        // Check if cache is valid for resumes/roles
        const storedVersion = parseInt(localStorage.getItem(`${prefixedKey}_version`) || '0');

        if (cacheKey === 'resumes' && cache.resumes && cache.resumesVersion === storedVersion) {
            return cache.resumes;
        }
        if (cacheKey === 'roles' && cache.roles && cache.rolesVersion === storedVersion) {
            return cache.roles;
        }

        // Check generic cache for other keys
        if (cache.other.has(prefixedKey)) {
            return cache.other.get(prefixedKey);
        }

        // Cache miss - load from localStorage
        try {
            const item = localStorage.getItem(prefixedKey);
            if (item === null) {
                return defaultValue;
            }
            const parsed = JSON.parse(item);

            // Validate data structure for critical keys
            if (cacheKey === 'resumes' && !Array.isArray(parsed)) {
                localStorage.removeItem(prefixedKey);
                localStorage.removeItem(`${prefixedKey}_version`);
                return defaultValue;
            }
            if (cacheKey === 'roles' && !Array.isArray(parsed)) {
                localStorage.removeItem(prefixedKey);
                localStorage.removeItem(`${prefixedKey}_version`);
                return defaultValue;
            }

            // Update appropriate cache
            if (cacheKey === 'resumes') {
                cache.resumes = parsed;
                cache.resumesVersion = storedVersion;
            } else if (cacheKey === 'roles') {
                cache.roles = parsed;
                cache.rolesVersion = storedVersion;
            } else {
                cache.other.set(prefixedKey, parsed);
            }

            return parsed;
        } catch (e) {
            // Clear corrupted data
            try {
                localStorage.removeItem(prefixedKey);
                localStorage.removeItem(`${prefixedKey}_version`);
            } catch (clearError) {
                // Failed to clear corrupted data
            }

            return defaultValue;
        }
    }

    // Set item in storage with optional sync write and immediate cache update
    function set(key, value, options = {}) {
        const cacheKey = key;

        // For critical keys (resumes, roles), ALWAYS use write lock to prevent race conditions
        if (cacheKey === 'resumes' || cacheKey === 'roles') {
            return setWithLock(key, value, options);
        }

        // Non-critical keys use original implementation
        const prefixedKey = getKey(key);
        const forceSync = options.forceSync || false;

        // Increment version
        const versionKey = `${prefixedKey}_version`;
        const newVersion = parseInt(localStorage.getItem(versionKey) || '0') + 1;

        // Update cache immediately (synchronous for fast reads)
        cache.other.set(prefixedKey, value);

        // Function to write to localStorage
        const writeToStorage = () => {
            try {
                const serialized = JSON.stringify(value);
                localStorage.setItem(prefixedKey, serialized);
                localStorage.setItem(versionKey, newVersion.toString());
            } catch (e) {
                if (e.name === 'QuotaExceededError') {
                    EventBus.emit('storage:quota-exceeded', {
                        key: cacheKey,
                        size: JSON.stringify(value).length
                    });
                }
            }
        };

        // Write synchronously if forceSync is true (for critical initial data)
        // Otherwise write asynchronously with queue (non-blocking for better performance)
        if (forceSync) {
            writeToStorage();
        } else {
            enqueueWrite(prefixedKey, value, versionKey, newVersion);
        }

        return true;
    }

    // Write with lock to prevent race conditions on critical keys
    function setWithLock(key, value, options = {}) {
        const prefixedKey = getKey(key);
        const cacheKey = key;

        // Get or create lock for this key
        let lockPromise = writeLocks.get(cacheKey) || Promise.resolve();

        // Chain this write onto the lock
        const writePromise = lockPromise.then(() => {
            return new Promise((resolve, reject) => {
                try {
                    // Increment version
                    const versionKey = `${prefixedKey}_version`;
                    const newVersion = parseInt(localStorage.getItem(versionKey) || '0') + 1;

                    // Update cache immediately
                    if (cacheKey === 'resumes') {
                        cache.resumes = value;
                        cache.resumesVersion = newVersion;
                    } else if (cacheKey === 'roles') {
                        cache.roles = value;
                        cache.rolesVersion = newVersion;
                    }

                    // Write to localStorage (synchronous but queued)
                    const serialized = JSON.stringify(value);
                    localStorage.setItem(prefixedKey, serialized);
                    localStorage.setItem(versionKey, newVersion.toString());

                    resolve();
                } catch (e) {
                    if (e.name === 'QuotaExceededError') {
                        EventBus.emit('storage:quota-exceeded', {
                            key: cacheKey,
                            size: JSON.stringify(value).length
                        });
                        reject(new Error('QUOTA_EXCEEDED'));
                    } else {
                        reject(e);
                    }
                }
            });
        });

        // Update lock
        writeLocks.set(cacheKey, writePromise);

        // Clean up lock after completion
        writePromise.finally(() => {
            if (writeLocks.get(cacheKey) === writePromise) {
                writeLocks.delete(cacheKey);
            }
        });

        return writePromise;
    }

    // Enqueue async write to prevent race conditions
    function enqueueWrite(key, value, versionKey, version) {
        // Cancel pending write for same key (debounce)
        if (pendingWrites.has(key)) {
            clearTimeout(pendingWrites.get(key));
        }

        // Debounce: wait 50ms for additional writes to same key
        const timeoutId = setTimeout(() => {
            writeQueue = writeQueue.then(() => {
                try {
                    const serialized = JSON.stringify(value);
                    localStorage.setItem(key, serialized);
                    localStorage.setItem(versionKey, version.toString());
                    pendingWrites.delete(key);
                } catch (e) {
                    pendingWrites.delete(key);
                }
            });
        }, 50);

        pendingWrites.set(key, timeoutId);
    }

    // Flush all pending writes (useful for testing or before critical operations)
    function flush() {
        // Wait for any pending timeouts to fire
        return new Promise((resolve) => {
            const pendingTimeouts = Array.from(pendingWrites.values());

            if (pendingTimeouts.length === 0) {
                // No pending writes, wait for current queue
                writeQueue.then(resolve);
                return;
            }

            // Wait for all debounce timeouts to complete
            Promise.all(
                pendingTimeouts.map(timeoutId =>
                    new Promise(r => {
                        const originalTimeout = timeoutId;
                        // Can't wait for setTimeout directly, so just wait a bit longer
                        setTimeout(r, 100);
                    })
                )
            ).then(() => writeQueue).then(resolve);
        });
    }

    // Remove item from storage
    function remove(key) {
        const prefixedKey = getKey(key);
        const cacheKey = key;

        try {
            localStorage.removeItem(prefixedKey);
            localStorage.removeItem(`${prefixedKey}_version`);

            // Clear appropriate cache
            if (cacheKey === 'resumes') {
                cache.resumes = null;
                cache.resumesVersion = 0;
            } else if (cacheKey === 'roles') {
                cache.roles = null;
                cache.rolesVersion = 0;
            } else {
                cache.other.delete(prefixedKey);
            }

            return true;
        } catch (e) {
            return false;
        }
    }

    // Invalidate cache for specific keys or all
    function invalidateCache(type = 'all') {
        if (type === 'resumes' || type === 'all') {
            cache.resumes = null;
            cache.resumesVersion = 0;
        }
        if (type === 'roles' || type === 'all') {
            cache.roles = null;
            cache.rolesVersion = 0;
        }
        if (type === 'all') {
            cache.other.clear();
        }
    }

    // Check if key exists
    function has(key) {
        const prefixedKey = getKey(key);
        return localStorage.getItem(prefixedKey) !== null;
    }

    // Get all items with a specific namespace prefix
    function getAll(namespace) {
        const result = {};
        const searchPrefix = getKey(namespace);

        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith(searchPrefix)) {
                const shortKey = key.replace(PREFIX, '');
                result[shortKey] = get(shortKey);
            }
        }

        return result;
    }

    // Get all keys with a specific namespace prefix
    function keys(namespace = '') {
        const result = [];
        const searchPrefix = getKey(namespace);

        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith(searchPrefix)) {
                result.push(key.replace(PREFIX, ''));
            }
        }

        return result;
    }

    // Clear all app data
    function clear() {
        const appKeys = keys();
        appKeys.forEach(key => remove(key));
        cache.clear();
    }

    // Clear cache only (useful when suspecting stale data)
    function clearCache() {
        cache.clear();
    }

    // Export all data as JSON
    function exportData() {
        const data = {
            version: Config.APP_VERSION,
            exportedAt: new Date().toISOString(),
            data: {}
        };

        const allKeys = keys();
        allKeys.forEach(key => {
            data.data[key] = get(key);
        });

        return JSON.stringify(data, null, 2);
    }

    // Import data from JSON
    function importData(jsonString) {
        try {
            const imported = JSON.parse(jsonString);

            if (!imported.data) {
                throw new Error('Invalid import format: missing data property');
            }

            // Clear existing data
            clear();

            // Import new data
            Object.entries(imported.data).forEach(([key, value]) => {
                set(key, value);
            });

            EventBus.emit('storage:imported', {
                version: imported.version,
                keysImported: Object.keys(imported.data).length
            });

            return true;
        } catch (e) {
            return false;
        }
    }

    // Get storage usage info
    function getUsageInfo() {
        let totalSize = 0;
        const details = {};

        const allKeys = keys();
        allKeys.forEach(key => {
            const item = localStorage.getItem(getKey(key));
            if (item) {
                const size = new Blob([item]).size;
                totalSize += size;
                details[key] = size;
            }
        });

        return {
            totalBytes: totalSize,
            totalMB: (totalSize / (1024 * 1024)).toFixed(2),
            itemCount: allKeys.length,
            details
        };
    }

    // Auto-cleanup on quota exceeded (deferred registration)
    function setupQuotaCleanup() {
        if (typeof EventBus === 'undefined') {
            setTimeout(setupQuotaCleanup, 100);
            return;
        }

        EventBus.on('storage:quota-exceeded', async (data) => {
            const resumes = get('resumes', []);
            if (resumes.length === 0) return;

            // Strategy 1: Remove normalizedText (can be recomputed)
            let saved = 0;
            resumes.forEach(resume => {
                if (resume.normalizedText) {
                    saved += resume.normalizedText.length;
                    delete resume.normalizedText;
                }
            });

            if (saved > 0) {
                await set('resumes', resumes, { forceSync: true });
            }

            // Strategy 2: Compress old resumes (>7 days)
            const OLD_THRESHOLD = 7 * 24 * 60 * 60 * 1000;
            const now = Date.now();
            let compressed = 0;

            resumes.forEach(resume => {
                if (resume.uploadedAt && (now - resume.uploadedAt) > OLD_THRESHOLD) {
                    if (resume.rawText && resume.rawText.length > 30000) {
                        const oldSize = resume.rawText.length;
                        resume.rawText = resume.rawText.substring(0, 30000) + '\n... [archived, too old] ...';
                        compressed += (oldSize - resume.rawText.length);
                    }
                }
            });

            if (compressed > 0) {
                await set('resumes', resumes, { forceSync: true });
            }

            // Emit warning to user
            if (typeof EventBus !== 'undefined') {
                EventBus.emit('app:show-toast', {
                    message: 'Storage optimized. Removed non-essential data to make room.',
                    type: 'warning'
                });
            }
        });
    }

    // Start deferred setup
    setupQuotaCleanup();

    // Public API
    return {
        get,
        set,
        remove,
        has,
        getAll,
        keys,
        clear,
        clearCache,
        invalidateCache,
        exportData,
        importData,
        getUsageInfo,
        flush  // NEW: Flush pending writes
    };
})();

// Make Storage available globally
window.Storage = Storage;
