/* ==========================================================================
   Resume Screener - Dashboard UI Module
   Dashboard view and statistics display
   ========================================================================== */

const DashboardUI = (function() {
    'use strict';

    let initialized = false;
    let eventUnsubscribers = [];

    // Animate stat value changes
    function animateStatValue(elementId, newValue) {
        const element = document.getElementById(elementId);
        if (!element) return;

        const oldValue = parseInt(element.textContent) || 0;

        // If value changed, animate it
        if (oldValue !== newValue) {
            element.classList.add('updated');

            // Animate from old to new value
            const duration = 500;
            const steps = 20;
            const increment = (newValue - oldValue) / steps;
            const stepDuration = duration / steps;
            let currentStep = 0;

            const interval = setInterval(() => {
                currentStep++;
                const currentValue = Math.round(oldValue + (increment * currentStep));
                element.textContent = currentValue;

                if (currentStep >= steps) {
                    clearInterval(interval);
                    element.textContent = newValue;

                    // Remove animation class after animation completes
                    setTimeout(() => {
                        element.classList.remove('updated');
                    }, 500);
                }
            }, stepDuration);
        } else {
            element.textContent = newValue;
        }
    }

    // Update dashboard statistics
    function updateStats() {
        const stats = ResumeManager.getStats();
        const roles = RoleManager.getAll();

        // Update dashboard cards with animation
        animateStatValue('dashTotalResumes', stats.total);
        animateStatValue('dashPending', stats.pending);
        animateStatValue('dashShortlisted', stats.shortlisted);
        animateStatValue('dashRejected', stats.rejected);

        // Update role list
        updateRoleList(roles, stats.byRole);
    }

    // Update sidebar role list
    function updateRoleList(roles, statsByRole) {
        const roleList = document.getElementById('roleList');

        if (roles.length === 0) {
            roleList.innerHTML = '<div class="empty-state-small">No roles created yet</div>';
            return;
        }

        roleList.innerHTML = roles.map(role => {
            const roleStats = statsByRole[role.id] || {
                total: 0,
                pending: 0,
                shortlisted: 0,
                rejected: 0
            };

            return `
                <div class="role-item" data-role-id="${role.id}">
                    <div class="role-item-header" data-role-id="${role.id}">
                        <div class="role-item-left">
                            <span class="role-item-name">${escapeHtml(role.name)}</span>
                        </div>
                        <span class="role-item-count">${roleStats.total}</span>
                    </div>
                </div>
            `;
        }).join('');

        // Add click handlers to open role detail
        roleList.querySelectorAll('.role-item-header').forEach(header => {
            header.addEventListener('click', () => {
                const roleId = header.dataset.roleId;
                App.showRoleDetail(roleId);
            });
        });
    }

    // Update recent activity
    function updateActivity() {
        const activityList = document.getElementById('activityList');
        const resumes = ResumeManager.getAll();

        // Get recent decisions
        const activities = [];

        resumes.forEach(resume => {
            Object.entries(resume.evaluations || {}).forEach(([roleId, evaluation]) => {
                if (evaluation.decidedAt) {
                    const role = RoleManager.get(roleId);
                    activities.push({
                        type: evaluation.status,
                        candidateName: resume.candidate?.name || resume.fileName,
                        roleName: role?.name || 'Unknown Role',
                        timestamp: evaluation.decidedAt
                    });
                }
            });

            // Also track uploads
            if (resume.uploadedAt) {
                activities.push({
                    type: 'uploaded',
                    candidateName: resume.candidate?.name || resume.fileName,
                    roleName: '',
                    timestamp: resume.uploadedAt
                });
            }
        });

        // Sort by timestamp descending and take top 10
        activities.sort((a, b) => b.timestamp - a.timestamp);
        const recent = activities.slice(0, 10);

        if (recent.length === 0) {
            activityList.innerHTML = `
                <div class="empty-state">
                    <svg width="48" height="48" viewBox="0 0 48 48" fill="currentColor" opacity="0.3">
                        <path d="M24 4C12.95 4 4 12.95 4 24s8.95 20 20 20 20-8.95 20-20S35.05 4 24 4zm2 30h-4v-4h4v4zm0-8h-4V14h4v12z"/>
                    </svg>
                    <p>No recent activity</p>
                    <span>Upload resumes or create roles to get started</span>
                </div>
            `;
            return;
        }

        activityList.innerHTML = recent.map(activity => {
            let icon, iconClass, text;

            switch (activity.type) {
                case 'shortlisted':
                    icon = '&#10003;';
                    iconClass = 'success';
                    text = `<strong>${escapeHtml(activity.candidateName)}</strong> was shortlisted for ${escapeHtml(activity.roleName)}`;
                    break;
                case 'rejected':
                    icon = '&#10007;';
                    iconClass = 'danger';
                    text = `<strong>${escapeHtml(activity.candidateName)}</strong> was rejected for ${escapeHtml(activity.roleName)}`;
                    break;
                case 'uploaded':
                    icon = '&#8593;';
                    iconClass = 'primary';
                    text = `Resume uploaded: <strong>${escapeHtml(activity.candidateName)}</strong>`;
                    break;
                default:
                    icon = '&#8226;';
                    iconClass = 'primary';
                    text = `${escapeHtml(activity.candidateName)}`;
            }

            return `
                <div class="activity-item">
                    <div class="activity-icon ${iconClass}">${icon}</div>
                    <div class="activity-content">
                        <div class="activity-text">${text}</div>
                        <div class="activity-time">${formatTimeAgo(activity.timestamp)}</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    // Format timestamp as "time ago"
    function formatTimeAgo(timestamp) {
        const seconds = Math.floor((Date.now() - timestamp) / 1000);

        if (seconds < 60) return 'Just now';
        if (seconds < 3600) return `${Math.floor(seconds / 60)} minutes ago`;
        if (seconds < 86400) return `${Math.floor(seconds / 3600)} hours ago`;
        if (seconds < 604800) return `${Math.floor(seconds / 86400)} days ago`;

        return new Date(timestamp).toLocaleDateString();
    }

    // Escape HTML to prevent XSS
    function escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Initialize dashboard
    function init() {
        // Prevent multiple initializations
        if (initialized) {
            refresh();
            return;
        }

        updateStats();
        updateActivity();

        // Quick action handlers
        document.getElementById('quickNewRoleBtn').addEventListener('click', () => {
            App.showRoleEditor();
        });

        document.getElementById('viewRolesBtn').addEventListener('click', () => {
            // Already on dashboard showing roles, just refresh
            refresh();
        });

        // Listen for data changes - Store unsubscribe functions
        eventUnsubscribers.push(
            EventBus.on('resume:added', () => {
                updateStats();
                updateActivity();
            })
        );

        eventUnsubscribers.push(
            EventBus.on('resume:updated', () => {
                updateStats();
                updateActivity();
            })
        );

        eventUnsubscribers.push(
            EventBus.on('resume:status-changed', () => {
                updateStats();
                updateActivity();
            })
        );

        eventUnsubscribers.push(
            EventBus.on('resume:deleted', () => {
                updateStats();
                updateActivity();
            })
        );

        eventUnsubscribers.push(
            EventBus.on('role:created', () => {
                updateStats();
            })
        );

        eventUnsubscribers.push(
            EventBus.on('role:updated', () => {
                updateStats();
            })
        );

        eventUnsubscribers.push(
            EventBus.on('role:deleted', () => {
                updateStats();
            })
        );

        eventUnsubscribers.push(
            EventBus.on('resumes:cleared', () => {
                updateStats();
                updateActivity();
            })
        );

        initialized = true;
    }

    // Cleanup function
    function destroy() {
        eventUnsubscribers.forEach(unsub => unsub());
        eventUnsubscribers = [];
        initialized = false;
    }

    // Refresh dashboard
    function refresh() {
        updateStats();
        updateActivity();
    }

    // Public API
    return {
        init,
        destroy,
        refresh,
        updateStats,
        updateActivity,
        escapeHtml,
        formatTimeAgo
    };
})();

// Make DashboardUI available globally
window.DashboardUI = DashboardUI;
