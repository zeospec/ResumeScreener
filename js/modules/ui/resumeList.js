/* ==========================================================================
   Resume Screener - Resume List UI Module
   Display filtered lists of resumes by role and status
   ========================================================================== */

const ResumeListUI = (function() {
    'use strict';

    let currentRoleId = null;
    let currentFilter = 'all'; // all, pending, shortlisted, rejected

    // Show resume list for a specific role and filter
    function show(roleId, filter = 'all') {
        currentRoleId = roleId;
        currentFilter = filter;

        const role = RoleManager.get(roleId);
        if (!role) {
            return;
        }

        // Update header
        updateHeader(role, filter);

        // Get filtered resumes
        const resumes = getFilteredResumes(roleId, filter);

        // Render resume list
        renderResumeList(resumes, role);

        // Update sidebar active state
        updateSidebarActiveState(roleId, filter);
    }

    // Update view header
    function updateHeader(role, filter) {
        const header = document.getElementById('resumeListHeader');
        const filterLabels = {
            'all': 'All Resumes',
            'pending': 'Pending Review',
            'shortlisted': 'Shortlisted',
            'rejected': 'Rejected'
        };

        header.innerHTML = `
            <div class="view-header">
                <button class="btn btn-ghost" id="resumeListBackBtn">
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
                        <path fill-rule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clip-rule="evenodd"/>
                    </svg>
                    Back
                </button>
                <div class="view-header-content">
                    <h1>${escapeHtml(role.name)}</h1>
                    <span class="view-subtitle">${filterLabels[filter]}</span>
                </div>
                <div class="view-actions">
                    <button class="btn btn-primary btn-sm" id="bulkReanalyzeBtn" title="Re-run AI analysis on all resumes for this role">
                        <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
                            <path fill-rule="evenodd" d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.057a1 1 0 011.276.61A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0v-2.101a7.002 7.002 0 01-11.601-2.566 1 1 0 01.61-1.276z" clip-rule="evenodd"/>
                        </svg>
                        Bulk Re-analyze
                    </button>
                    <button class="btn btn-secondary" id="exportFilteredBtn">
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                            <path d="M3 14a1 1 0 011-1h8a1 1 0 110 2H4a1 1 0 01-1-1zm2.293-6.707a1 1 0 011.414 0L8 8.586V1a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z"/>
                        </svg>
                        Export CSV
                    </button>
                </div>
            </div>
            <div class="filter-tabs" id="filterTabs">
                <button class="filter-tab ${filter === 'all' ? 'active' : ''}" data-filter="all">
                    All <span class="filter-count" id="countAll">0</span>
                </button>
                <button class="filter-tab ${filter === 'pending' ? 'active' : ''}" data-filter="pending">
                    Pending <span class="filter-count" id="countPending">0</span>
                </button>
                <button class="filter-tab ${filter === 'shortlisted' ? 'active' : ''}" data-filter="shortlisted">
                    Shortlisted <span class="filter-count" id="countShortlisted">0</span>
                </button>
                <button class="filter-tab ${filter === 'rejected' ? 'active' : ''}" data-filter="rejected">
                    Rejected <span class="filter-count" id="countRejected">0</span>
                </button>
            </div>
        `;

        // Update filter counts
        updateFilterCounts(role.id);

        // Add event listeners
        document.getElementById('resumeListBackBtn').addEventListener('click', () => {
            App.showDashboard();
        });

        document.getElementById('bulkReanalyzeBtn').addEventListener('click', async () => {
            await bulkReanalyze(role.id, filter);
        });

        document.getElementById('exportFilteredBtn').addEventListener('click', () => {
            exportFiltered(role.id, filter);
        });

        document.querySelectorAll('.filter-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                const newFilter = tab.dataset.filter;
                show(role.id, newFilter);
            });
        });
    }

    // Get filtered resumes based on role and status
    function getFilteredResumes(roleId, filter) {
        const allResumes = ResumeManager.getByRole(roleId);

        if (filter === 'all') {
            return allResumes;
        }

        return allResumes.filter(resume => {
            const evaluation = resume.evaluations[roleId];
            return evaluation && evaluation.status === filter;
        });
    }

    // Update filter counts
    function updateFilterCounts(roleId) {
        const allResumes = ResumeManager.getByRole(roleId);
        const pending = allResumes.filter(r => !r.evaluations[roleId]?.status || r.evaluations[roleId]?.status === 'pending').length;
        const shortlisted = allResumes.filter(r => r.evaluations[roleId]?.status === 'shortlisted').length;
        const rejected = allResumes.filter(r => r.evaluations[roleId]?.status === 'rejected').length;

        document.getElementById('countAll').textContent = allResumes.length;
        document.getElementById('countPending').textContent = pending;
        document.getElementById('countShortlisted').textContent = shortlisted;
        document.getElementById('countRejected').textContent = rejected;
    }

    // Render resume list
    function renderResumeList(resumes, role) {
        const container = document.getElementById('resumeListContent');

        if (resumes.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <svg width="64" height="64" viewBox="0 0 64 64" fill="currentColor" opacity="0.3">
                        <path d="M16 8h24l8 8v40H16V8zm22 2H18v44h28V18h-8v-8z"/>
                    </svg>
                    <p>No resumes found</p>
                    <span>${getEmptyStateMessage(currentFilter)}</span>
                </div>
            `;
            return;
        }

        container.innerHTML = `
            <div class="resume-cards-grid">
                ${resumes.map(resume => renderResumeCard(resume, role)).join('')}
            </div>
        `;

        // Add click handlers
        container.querySelectorAll('.resume-card').forEach(card => {
            card.addEventListener('click', () => {
                const resumeId = card.dataset.resumeId;
                App.showResumeDetail(resumeId, role.id);
            });
        });
    }

    // Render individual resume card
    function renderResumeCard(resume, role) {
        const evaluation = resume.evaluations[role.id] || {};
        const score = evaluation.score || 0;
        const status = evaluation.status || 'pending';
        const candidateName = resume.candidate?.name || resume.fileName;

        // Status badge
        const statusConfig = {
            'pending': { label: 'Pending', class: 'warning' },
            'shortlisted': { label: 'Shortlisted', class: 'success' },
            'rejected': { label: 'Rejected', class: 'danger' }
        };
        const statusInfo = statusConfig[status] || statusConfig['pending'];

        // Score color
        let scoreClass = 'neutral';
        if (score >= 70) scoreClass = 'success';
        else if (score >= 50) scoreClass = 'warning';
        else if (score > 0) scoreClass = 'danger';

        // Matched skills
        const matchedSkills = evaluation.matchedSkills || [];
        const topSkills = matchedSkills.slice(0, 5).map(s =>
            typeof s === 'string' ? s : s.name
        ).join(', ');

        // Date
        const uploadDate = new Date(resume.uploadedAt).toLocaleDateString();
        const decidedDate = evaluation.decidedAt ?
            new Date(evaluation.decidedAt).toLocaleDateString() : null;

        return `
            <div class="resume-card" data-resume-id="${resume.id}">
                <div class="resume-card-header">
                    <div class="resume-card-info">
                        <h3 class="resume-card-name">${escapeHtml(candidateName)}</h3>
                        <span class="badge badge-${statusInfo.class}">${statusInfo.label}</span>
                    </div>
                    <div class="score-badge score-${scoreClass}">
                        ${score.toFixed(0)}
                    </div>
                </div>
                <div class="resume-card-body">
                    ${resume.candidate?.email ? `
                        <div class="resume-info-row">
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                                <path d="M2 3a1 1 0 011-1h10a1 1 0 011 1v10a1 1 0 01-1 1H3a1 1 0 01-1-1V3zm9.707 4.707L8 11.414 4.293 7.707a1 1 0 011.414-1.414L8 8.586l2.293-2.293a1 1 0 011.414 1.414z"/>
                            </svg>
                            <span>${escapeHtml(resume.candidate.email)}</span>
                        </div>
                    ` : ''}
                    ${resume.extracted?.yearsExperience ? `
                        <div class="resume-info-row">
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                                <path d="M3 3a2 2 0 012-2h6a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V3z"/>
                            </svg>
                            <span>${resume.extracted.yearsExperience} years experience</span>
                        </div>
                    ` : ''}
                    ${topSkills ? `
                        <div class="resume-info-row skills-row">
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                                <path d="M8 2a1 1 0 011 1v1h3a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V6a2 2 0 012-2h3V3a1 1 0 011-1z"/>
                            </svg>
                            <span class="skills-preview">${topSkills}</span>
                        </div>
                    ` : ''}
                </div>
                <div class="resume-card-footer">
                    <span class="text-muted text-sm">
                        ${decidedDate ? `Decided: ${decidedDate}` : `Uploaded: ${uploadDate}`}
                    </span>
                </div>
            </div>
        `;
    }

    // Get empty state message based on filter
    function getEmptyStateMessage(filter) {
        const messages = {
            'all': 'Upload resumes for this role to get started',
            'pending': 'All resumes have been reviewed',
            'shortlisted': 'No candidates shortlisted yet',
            'rejected': 'No candidates rejected yet'
        };
        return messages[filter] || messages['all'];
    }

    // Export filtered resumes
    function exportFiltered(roleId, filter) {
        const role = RoleManager.get(roleId);
        const resumes = getFilteredResumes(roleId, filter);

        if (resumes.length === 0) {
            alert('No resumes to export');
            return;
        }

        // Generate CSV
        const headers = [
            'Name', 'Email', 'Phone', 'Score', 'Status',
            'Years Experience', 'Education', 'Matched Skills', 'Missing Skills',
            'Uploaded At', 'Decided At', 'Notes'
        ];

        const rows = resumes.map(resume => {
            const evaluation = resume.evaluations[roleId] || {};
            return [
                resume.candidate?.name || resume.fileName,
                resume.candidate?.email || '',
                resume.candidate?.phone || '',
                evaluation.score || '',
                evaluation.status || 'pending',
                resume.extracted?.yearsExperience || '',
                resume.extracted?.educationLevel || '',
                (evaluation.matchedSkills || []).map(s => typeof s === 'string' ? s : s.name).join('; '),
                (evaluation.missingSkills || []).map(s => typeof s === 'string' ? s : s.name).join('; '),
                resume.uploadedAt ? new Date(resume.uploadedAt).toISOString() : '',
                evaluation.decidedAt ? new Date(evaluation.decidedAt).toISOString() : '',
                evaluation.notes || ''
            ];
        });

        const csvContent = [
            headers.join(','),
            ...rows.map(row => row.map(cell =>
                `"${String(cell).replace(/"/g, '""')}"`
            ).join(','))
        ].join('\n');

        // Download
        const blob = new Blob([csvContent], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${role.name}_${filter}_${new Date().toISOString().split('T')[0]}.csv`;
        a.click();
        URL.revokeObjectURL(url);

        showToast('success', `Exported ${resumes.length} resumes`);
    }

    // Bulk re-analyze resumes with AI
    async function bulkReanalyze(roleId, filter) {
        const resumes = getFilteredResumes(roleId, filter);

        if (resumes.length === 0) {
            App.showToast('No resumes to re-analyze', 'warning');
            return;
        }

        if (!window.ResumeManager || !window.ResumeManager.reanalyzeWithAI) {
            App.showToast('Re-analyze feature not available', 'error');
            return;
        }

        const confirmMessage = `Re-analyze ${resumes.length} resume(s) with AI?\n\nThis will:\n• Update AI analysis for all resumes\n• Recalculate scores with the latest model\n• Cost approximately $${(resumes.length * 0.003).toFixed(2)}\n\nContinue?`;

        if (!confirm(confirmMessage)) {
            return;
        }

        try {
            App.showLoading(`Re-analyzing ${resumes.length} resumes...`);

            let success = 0;
            let failed = 0;

            for (let i = 0; i < resumes.length; i++) {
                const resume = resumes[i];

                try {
                    await window.ResumeManager.reanalyzeWithAI(resume.id);
                    success++;
                } catch (error) {
                    failed++;
                }

                // Update progress
                App.showLoading(`Re-analyzing: ${i + 1}/${resumes.length} complete...`);

                // Small delay to avoid rate limiting
                if (i < resumes.length - 1) {
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
            }

            App.hideLoading();

            if (failed === 0) {
                App.showToast(`✓ Successfully re-analyzed ${success} resume(s)!`, 'success');
            } else {
                App.showToast(`Re-analysis complete: ${success} succeeded, ${failed} failed`, 'warning');
            }

            // Refresh the list to show updated scores
            show(roleId, filter);

        } catch (error) {
            App.hideLoading();
            App.showToast('Bulk re-analysis failed. Check console for details.', 'error');
        }
    }

    // Update sidebar active state
    function updateSidebarActiveState(roleId, filter) {
        // Remove all active classes
        document.querySelectorAll('.role-item, .role-filter-item').forEach(el => {
            el.classList.remove('active');
        });

        // Add active class to current item
        const filterItem = document.querySelector(
            `.role-filter-item[data-role-id="${roleId}"][data-filter="${filter}"]`
        );
        if (filterItem) {
            filterItem.classList.add('active');
            // Also expand parent role
            const roleItem = filterItem.closest('.role-item');
            if (roleItem) {
                roleItem.classList.add('expanded');
            }
        }
    }

    // Show toast notification
    function showToast(type, message) {
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.textContent = message;
        document.getElementById('toastContainer').appendChild(toast);

        setTimeout(() => {
            toast.classList.add('show');
        }, 10);

        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    // Escape HTML
    function escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Refresh current view
    function refresh() {
        if (currentRoleId) {
            show(currentRoleId, currentFilter);
        }
    }

    // Public API
    return {
        show,
        refresh
    };
})();

// Make ResumeListUI available globally
window.ResumeListUI = ResumeListUI;
