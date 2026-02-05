/* ==========================================================================
   Resume Screener - Main Application
   Application initialization and navigation
   ========================================================================== */

const App = (function() {
    'use strict';

    let currentView = 'dashboardView';
    let initialized = false;

    // Hide all views
    function hideAllViews() {
        document.querySelectorAll('.view').forEach(view => {
            view.classList.add('hidden');
        });
    }

    // Show a specific view
    function showView(viewId) {
        // Hide all views
        hideAllViews();

        // Show requested view
        const view = document.getElementById(viewId);
        if (view) {
            view.classList.remove('hidden');
            currentView = viewId;
        }
    }

    // Show dashboard
    function showDashboard() {
        showView('dashboardView');
        DashboardUI.refresh();
    }

    // Show role editor
    function showRoleEditor(roleId = null) {
        showView('roleEditorView');
        RoleEditorUI.show(roleId);
    }

    // Show role detail view
    function showRoleDetail(roleId) {
        showView('roleDetailView');
        RoleDetailUI.show(roleId);
    }

    // Show resume screening (DEPRECATED - now handled by role detail view)
    // function showResumeScreening(roleId = null) {
    //     showView('resumeScreeningView');
    //     ResumeViewUI.showScreening(roleId);
    // }

    // Show resume detail
    function showResumeDetail(resumeId, roleId) {
        showView('resumeDetailView');
        ResumeViewUI.showDetail(resumeId, roleId);
    }

    // Show toast notification
    function showToast(message, type = 'info') {
        const container = document.getElementById('toastContainer');

        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `
            <div class="toast-content">
                <div class="toast-message">${escapeHtml(message)}</div>
            </div>
            <button class="btn btn-ghost btn-sm" onclick="this.parentElement.remove()">
                &times;
            </button>
        `;

        container.appendChild(toast);

        // Auto remove after duration
        setTimeout(() => {
            if (toast.parentElement) {
                toast.remove();
            }
        }, Config.TOAST_DURATION);
    }

    // Escape HTML for XSS prevention
    function escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Initialize modal accessibility (ESC to close, focus trap)
    function initModalAccessibility() {
        // Get all modals
        const modals = document.querySelectorAll('.modal');

        modals.forEach(modal => {
            const modalId = modal.id;

            // ESC key to close modal
            const closeOnEsc = (e) => {
                if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
                    modal.classList.add('hidden');
                }
            };

            // Focus trap
            const trapFocus = (e) => {
                if (modal.classList.contains('hidden')) return;

                const focusableElements = modal.querySelectorAll(
                    'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
                );

                if (focusableElements.length === 0) return;

                const firstElement = focusableElements[0];
                const lastElement = focusableElements[focusableElements.length - 1];

                if (e.key === 'Tab') {
                    if (e.shiftKey && document.activeElement === firstElement) {
                        lastElement.focus();
                        e.preventDefault();
                    } else if (!e.shiftKey && document.activeElement === lastElement) {
                        firstElement.focus();
                        e.preventDefault();
                    }
                }
            };

            document.addEventListener('keydown', closeOnEsc);
            document.addEventListener('keydown', trapFocus);
        });
    }

    // Show loading overlay
    function showLoading(message = 'Processing...') {
        const overlay = document.getElementById('loadingOverlay');
        const text = document.getElementById('loadingText');
        text.textContent = message;
        overlay.classList.remove('hidden');
    }

    // Hide loading overlay
    function hideLoading() {
        const overlay = document.getElementById('loadingOverlay');
        overlay.classList.add('hidden');
    }

    // Export all data
    function exportData() {
        const data = Storage.exportData();
        const blob = new Blob([data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = `resume-screener-backup-${new Date().toISOString().split('T')[0]}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        showToast('Data exported successfully', 'success');
    }

    // Import data
    function importData() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json';

        input.onchange = async (e) => {
            const file = e.target.files[0];
            if (!file) return;

            try {
                const text = await file.text();
                const success = Storage.importData(text);

                if (success) {
                    showToast('Data imported successfully. Refreshing...', 'success');
                    setTimeout(() => location.reload(), 1000);
                } else {
                    showToast('Failed to import data. Invalid format.', 'error');
                }
            } catch (error) {
                showToast('Failed to read file', 'error');
            }
        };

        input.click();
    }

    // Export resumes as CSV
    function exportResumesCSV(roleId = null) {
        const csv = ResumeManager.exportCSV(roleId);
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = `resumes-${new Date().toISOString().split('T')[0]}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        showToast('CSV exported successfully', 'success');
    }

    // Initialize mobile menu
    function initMobileMenu() {
        const toggle = document.getElementById('mobileMenuToggle');
        const sidebar = document.querySelector('.sidebar');

        if (!toggle || !sidebar) return;

        // Create overlay
        const overlay = document.createElement('div');
        overlay.className = 'sidebar-overlay';
        document.body.appendChild(overlay);

        // Toggle menu
        toggle.addEventListener('click', () => {
            sidebar.classList.toggle('show');
            overlay.classList.toggle('show');

            // Toggle icon
            const menuIcon = toggle.querySelector('.menu-icon');
            const closeIcon = toggle.querySelector('.close-icon');
            menuIcon.classList.toggle('hidden');
            closeIcon.classList.toggle('hidden');

            // Update aria-expanded
            const isExpanded = sidebar.classList.contains('show');
            toggle.setAttribute('aria-expanded', isExpanded);
        });

        // Close on overlay click
        overlay.addEventListener('click', () => {
            sidebar.classList.remove('show');
            overlay.classList.remove('show');

            const menuIcon = toggle.querySelector('.menu-icon');
            const closeIcon = toggle.querySelector('.close-icon');
            menuIcon.classList.remove('hidden');
            closeIcon.classList.add('hidden');

            toggle.setAttribute('aria-expanded', 'false');
        });

        // Close on navigation
        sidebar.addEventListener('click', (e) => {
            if (e.target.closest('.role-filter-item, .role-item-header')) {
                if (window.innerWidth < 768) {
                    sidebar.classList.remove('show');
                    overlay.classList.remove('show');

                    const menuIcon = toggle.querySelector('.menu-icon');
                    const closeIcon = toggle.querySelector('.close-icon');
                    menuIcon.classList.remove('hidden');
                    closeIcon.classList.add('hidden');

                    toggle.setAttribute('aria-expanded', 'false');
                }
            }
        });
    }

    // Initialize application
    function init() {
        // Prevent multiple initializations
        if (initialized) {
            showDashboard();
            return;
        }

        // Initialize UI modules
        DashboardUI.init();
        RoleEditorUI.init();
        RoleDetailUI.init();
        ResumeViewUI.init();
        SettingsUI.init();

        // Header buttons
        document.getElementById('exportBtn').addEventListener('click', exportData);
        document.getElementById('importBtn').addEventListener('click', importData);

        // Show dashboard by default
        showDashboard();

        // Listen for keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            // Escape to go back
            if (e.key === 'Escape') {
                if (currentView !== 'dashboardView') {
                    showDashboard();
                }
            }
        });

        // Initialize mobile menu
        initMobileMenu();

        // Initialize modal accessibility
        initModalAccessibility();

        initialized = true;
    }

    // Note: Do NOT auto-initialize
    // App.init() will be called from AuthService after user authentication
    // This prevents the app from trying to show the dashboard before auth is ready

    // Public API
    return {
        init,
        showView,
        hideAllViews,
        showDashboard,
        showRoleEditor,
        showRoleDetail,
        // showResumeScreening, // REMOVED - replaced by role detail view
        showResumeDetail,
        showToast,
        showLoading,
        hideLoading,
        exportData,
        importData,
        exportResumesCSV,
        getCurrentView: () => currentView
    };
})();

// Make App available globally
window.App = App;
