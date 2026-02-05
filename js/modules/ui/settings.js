/* ==========================================================================
   Resume Screener - Settings UI Module
   Settings modal for API keys and configuration
   ========================================================================== */

const SettingsUI = (function() {
    'use strict';

    let modal = null;
    let initialized = false;

    // Open settings modal
    function open() {
        modal = document.getElementById('settingsModal');
        modal.classList.remove('hidden');

        // Load current values
        updateStatusIndicators();
        loadUsageStats();
    }

    // Close settings modal
    function close() {
        if (modal) {
            modal.classList.add('hidden');
            modal = null;
        }
    }

    // Update status indicators
    function updateStatusIndicators() {
        // Claude AI Backend status
        const claudeStatus = document.getElementById('claudeStatus');
        if (claudeStatus) {
            if (window.ClaudeService && window.ClaudeService.isInitialized()) {
                claudeStatus.className = 'status-badge connected';
                claudeStatus.textContent = '● Connected';
                claudeStatus.title = 'Backend is configured and ready';
            } else {
                claudeStatus.className = 'status-badge disconnected';
                claudeStatus.textContent = '● Not configured';
                claudeStatus.title = 'Backend URL not configured';
            }
        }

        // Firebase RTDB status
        const firebaseStatus = document.getElementById('firebaseStatus');
        if (firebaseStatus) {
            if (window.FirebaseConfig && window.FirebaseConfig.isInitialized()) {
                firebaseStatus.className = 'status-badge connected';
                firebaseStatus.textContent = '● Connected';
            } else {
                firebaseStatus.className = 'status-badge disconnected';
                firebaseStatus.textContent = '● Not configured';
            }
        }

        // Learning service status
        const learningStatus = document.getElementById('learningStatus');
        if (learningStatus) {
            if (window.FirebaseLearning && typeof window.FirebaseLearning.isInitialized === 'function' && window.FirebaseLearning.isInitialized()) {
                learningStatus.className = 'status-badge connected';
                learningStatus.textContent = '● Active';
            } else {
                learningStatus.className = 'status-badge disconnected';
                learningStatus.textContent = '● Inactive';
            }
        }
    }

    // Load usage statistics
    async function loadUsageStats() {
        try {
            // Count resumes with AI analysis
            const resumes = ResumeManager.getAll();
            const aiAnalyzedCount = resumes.filter(r => r.aiAnalysis).length;
            document.getElementById('aiAnalysisCount').textContent = aiAnalyzedCount;

            // Get API call count and cost from Firebase if available
            if (window.FirebaseLearning && typeof window.FirebaseLearning.getUsageStats === 'function') {
                try {
                    const usage = await window.FirebaseLearning.getUsageStats();
                    if (usage && typeof usage === 'object') {
                        document.getElementById('apiCallCount').textContent = usage.apiCalls || 0;

                        // Estimate cost: ~$0.03 per resume for analysis + scoring
                        const estimatedCost = (usage.apiCalls || 0) * 0.015; // rough estimate
                        document.getElementById('estimatedCost').textContent = `$${estimatedCost.toFixed(2)}`;
                    } else {
                        // Fallback if usage is null
                        document.getElementById('apiCallCount').textContent = aiAnalyzedCount * 2;
                        const estimatedCost = aiAnalyzedCount * 0.03;
                        document.getElementById('estimatedCost').textContent = `$${estimatedCost.toFixed(2)}`;
                    }
                } catch (err) {
                    // Fallback to local counting
                    document.getElementById('apiCallCount').textContent = aiAnalyzedCount * 2;
                    const estimatedCost = aiAnalyzedCount * 0.03;
                    document.getElementById('estimatedCost').textContent = `$${estimatedCost.toFixed(2)}`;
                }
            } else {
                // Fallback to local counting
                document.getElementById('apiCallCount').textContent = aiAnalyzedCount * 2; // rough estimate (analysis + scoring)
                const estimatedCost = aiAnalyzedCount * 0.03;
                document.getElementById('estimatedCost').textContent = `$${estimatedCost.toFixed(2)}`;
            }
        } catch (error) {
            // Silently fail
        }
    }

    // No settings to save anymore - just close the modal
    function closeModal() {
        close();
    }

    // Test Claude API connection (via backend)
    async function testClaudeConnection() {
        App.showToast('Testing backend connection...', 'info');

        try {
            // Test through backend instead of direct API call (avoids CORS)
            const response = await fetch(Config.CLOUD_FUNCTION_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    systemPrompt: 'You are a helpful assistant.',
                    userPrompt: 'Say "Hello" if you can read this.',
                    maxTokens: 20
                })
            });

            if (response.ok) {
                const data = await response.json();
                App.showToast('✓ Backend connection successful', 'success');
                document.getElementById('claudeStatus').className = 'status-badge connected';
                document.getElementById('claudeStatus').textContent = '● Connected';
            } else {
                const error = await response.json();
                App.showToast(`✗ Backend error: ${error.error || response.statusText}`, 'error');
                document.getElementById('claudeStatus').className = 'status-badge error';
                document.getElementById('claudeStatus').textContent = '● Error';
            }
        } catch (error) {
            App.showToast(`✗ Connection failed: ${error.message}`, 'error');
            document.getElementById('claudeStatus').className = 'status-badge error';
            document.getElementById('claudeStatus').textContent = '● Error';
        }
    }


    // Export all data
    function exportAllData() {
        try {
            const data = {
                roles: RoleManager.getAll(),
                resumes: ResumeManager.getAll(),
                config: Config,
                exportedAt: new Date().toISOString(),
                version: '1.0'
            };

            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `resume-screener-backup-${Date.now()}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            App.showToast('Data exported successfully', 'success');
        } catch (error) {
            App.showToast('Failed to export data', 'error');
        }
    }

    // Clear local data
    function clearLocalData() {
        if (!confirm('This will clear all roles and resumes from local storage. Firebase data will be preserved. Continue?')) {
            return;
        }

        try {
            // Clear roles and resumes
            localStorage.removeItem('roles');
            localStorage.removeItem('resumes');

            // Keep API keys and user ID
            // localStorage.removeItem('anthropic_api_key');
            // localStorage.removeItem('openai_api_key');
            // localStorage.removeItem('user_id');

            App.showToast('Local data cleared', 'success');

            // Reload to reflect changes
            setTimeout(() => {
                window.location.reload();
            }, 1000);
        } catch (error) {
            App.showToast('Failed to clear data', 'error');
        }
    }

    // Reset everything
    function resetEverything() {
        if (!confirm('⚠️ WARNING: This will delete ALL data including API keys, roles, resumes, and learning data. This cannot be undone! Continue?')) {
            return;
        }

        if (!confirm('Are you ABSOLUTELY sure? This action is irreversible!')) {
            return;
        }

        try {
            // Clear ALL localStorage
            localStorage.clear();

            App.showToast('All data reset. Reloading...', 'info');

            // Reload after brief delay
            setTimeout(() => {
                window.location.reload();
            }, 1500);
        } catch (error) {
            App.showToast('Failed to reset data', 'error');
        }
    }

    // Initialize
    function init() {
        // Prevent multiple initializations
        if (initialized) {
            return;
        }

        // Settings button in header
        document.getElementById('settingsBtn').addEventListener('click', open);

        // Close button
        document.getElementById('closeSettingsModal').addEventListener('click', close);

        // Backdrop click
        const modal = document.getElementById('settingsModal');
        modal.querySelector('.modal-backdrop').addEventListener('click', close);

        // Cancel button (now acts as close)
        document.getElementById('cancelSettingsBtn').addEventListener('click', close);

        // Save button (if it exists, just close the modal)
        const saveBtn = document.getElementById('saveSettingsBtn');
        if (saveBtn) {
            saveBtn.addEventListener('click', closeModal);
        }

        // Test connection buttons
        document.getElementById('testClaudeBtn').addEventListener('click', testClaudeConnection);

        // Data management buttons
        document.getElementById('exportDataBtn').addEventListener('click', exportAllData);
        document.getElementById('clearLocalDataBtn').addEventListener('click', clearLocalData);
        document.getElementById('resetAllBtn').addEventListener('click', resetEverything);

        initialized = true;
    }

    // Public API
    return {
        init,
        open,
        close,
        updateStatusIndicators,
        loadUsageStats
    };
})();

// Make SettingsUI available globally
window.SettingsUI = SettingsUI;
