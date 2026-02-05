/* ==========================================================================
   Resume Screener - Role Detail UI Module
   Detailed view for managing resumes within a specific role
   ========================================================================== */

const RoleDetailUI = (function() {
    'use strict';

    let currentRoleId = null;
    let currentFilter = 'all'; // all, pending, shortlisted, rejected
    let initialized = false;
    let eventUnsubscribers = []; // Store event unsubscribe functions

    // Virtual scrolling state
    let virtualScrollState = {
        scrollTop: 0,
        containerHeight: 600,
        rowHeight: 80, // Approximate height of each table row
        buffer: 5, // Render 5 extra rows above/below viewport
        currentResumes: [] // Store current resumes for scroll handler
    };

    // Cleanup event listeners
    function cleanupEventListeners() {
        eventUnsubscribers.forEach(unsub => unsub());
        eventUnsubscribers = [];

        // Remove virtual scroll listener
        const container = document.getElementById('roleResumesGrid');
        if (container) {
            const scrollContainer = container.querySelector('.table-container[data-virtual-scroll]');
            if (scrollContainer) {
                scrollContainer.removeEventListener('scroll', handleVirtualScroll);
            }
        }

        // Clear any pending scroll timeouts
        if (handleVirtualScroll.timeout) {
            clearTimeout(handleVirtualScroll.timeout);
            handleVirtualScroll.timeout = null;
        }
    }

    // Show role detail view
    function show(roleId) {
        if (!roleId) {
            return;
        }

        // Clean up any existing event listeners from previous role view
        cleanupEventListeners();

        currentRoleId = roleId;
        const role = RoleManager.get(roleId);

        if (!role) {
            App.showToast('Role not found', 'error');
            return;
        }

        // Recover any stuck resumes before displaying
        ResumeManager.recoverStuckResumes(roleId).then(recovered => {
            if (recovered > 0) {
                App.showToast(`Recovered ${recovered} stuck resume(s)`, 'info');
            }
        });

        // Update header
        document.getElementById('roleDetailTitle').textContent = role.name;
        document.getElementById('roleDetailSubtitle').textContent = role.department || '';

        // Display role information
        displayRoleInfo(role);

        // Load and display resumes for this role
        currentFilter = 'all';  // Reset filter when showing new role
        loadResumes(roleId, 'all');

        // Update statistics
        updateStatistics(roleId);

        // Register event listeners for AI completion and failures
        setupEventListeners(roleId);

        // Show the view
        App.hideAllViews();
        document.getElementById('roleDetailView').classList.remove('hidden');
    }

    // Setup event listeners for real-time UI updates
    function setupEventListeners(roleId) {
        // Listen for NEW resumes being added (REAL-TIME UPDATE)
        eventUnsubscribers.push(
            EventBus.on('resume:added', (resume) => {
                // Check if this resume belongs to our role
                if (resume.roleId === roleId || (resume.evaluations && resume.evaluations[roleId])) {
                    loadResumes(roleId, currentFilter);
                    updateStatistics(roleId);
                }
            })
        );

        // Listen for resume updates (evaluations added/changed)
        eventUnsubscribers.push(
            EventBus.on('resume:updated', (resume) => {
                // Check if this resume belongs to our role
                if (resume.roleId === roleId || (resume.evaluations && resume.evaluations[roleId])) {
                    loadResumes(roleId, currentFilter);
                    updateStatistics(roleId);
                }
            })
        );

        // Listen for AI completion to update UI in real-time
        eventUnsubscribers.push(
            EventBus.on('resume:ai-completed', (data) => {
                if (data.roleId === roleId) {
                    loadResumes(roleId, currentFilter);
                    updateStatistics(roleId);
                }
            })
        );

        // Listen for AI failures to show error state
        eventUnsubscribers.push(
            EventBus.on('resume:ai-failed', (data) => {
                if (data.roleId === roleId) {
                    App.showToast(`AI analysis failed: ${data.error}`, 'error');
                    loadResumes(roleId, currentFilter);
                    updateStatistics(roleId);
                }
            })
        );

        // Listen for resume processing start
        eventUnsubscribers.push(
            EventBus.on('resume:processing', () => {
                // Refresh UI to show processing status
                loadResumes(roleId, currentFilter);
            })
        );

        // Listen for re-analyze queue completion
        eventUnsubscribers.push(
            EventBus.on('resume:reanalyze-completed', (data) => {
                if (data.roleId === roleId) {
                    loadResumes(roleId, currentFilter);
                    updateStatistics(roleId);
                }
            })
        );
    }

    // Display role information
    function displayRoleInfo(role) {
        const content = document.getElementById('roleInfoContent');

        // Skills with detailed information
        const skillsList = role.criteria?.skills && role.criteria.skills.length > 0
            ? role.criteria.skills.map(skill => {
                const proficiencyBadge = skill.minimumProficiency
                    ? `<span class="badge badge-secondary" style="font-size: 0.7rem; margin-left: 4px;">${skill.minimumProficiency}</span>`
                    : '';
                const requiredBadge = skill.required
                    ? '<span class="badge badge-danger" style="font-size: 0.7rem; margin-left: 4px;">Required</span>'
                    : '';
                return `<span class="skill-tag">${escapeHtml(skill.name)}${proficiencyBadge}${requiredBadge}</span>`;
              }).join('')
            : '<span class="text-muted">No skills defined</span>';

        // Experience
        const hasExperience = role.criteria?.experience &&
            (role.criteria.experience.minYears !== undefined || role.criteria.experience.maxYears !== undefined);
        const expRange = hasExperience
            ? `${role.criteria.experience.minYears || 0} - ${role.criteria.experience.maxYears || 10} years (Weight: ${role.criteria.experience.weight || 20}%)`
            : '<span class="text-muted">Not configured</span>';

        // Education
        const hasEducation = role.criteria?.education &&
            (role.criteria.education.requiredLevel && role.criteria.education.requiredLevel !== 'none');
        let eduInfo = '<span class="text-muted">Not configured</span>';
        if (hasEducation) {
            const eduLevel = role.criteria.education.requiredLevel;
            const eduFields = role.criteria.education.preferredFields?.length > 0
                ? role.criteria.education.preferredFields.join(', ')
                : 'Any field';
            eduInfo = `${eduLevel} - ${eduFields} (Weight: ${role.criteria.education.weight || 15}%)`;
        }

        // Keywords should be objects with {term, weight}, but handle legacy string format
        const hasKeywords = role.criteria?.keywords && role.criteria.keywords.length > 0;
        const keywordsList = hasKeywords
            ? role.criteria.keywords.map(kw => {
                // Handle both string (legacy) and object format
                const term = typeof kw === 'string' ? kw : kw.term;
                return `<span class="badge badge-primary">${escapeHtml(term)}</span>`;
              }).join(' ')
            : '<span class="text-muted">Not configured</span>';

        // Scoring thresholds
        const hasScoring = role.scoring &&
            (role.scoring.shortlistThreshold !== undefined || role.scoring.autoRejectThreshold !== undefined);
        const shortlistThreshold = hasScoring ? (role.scoring.shortlistThreshold || 70) : 70;
        const autoRejectThreshold = hasScoring ? (role.scoring.autoRejectThreshold || 40) : 40;

        // Score blend weights
        const statisticalWeight = role.scoring?.statisticalWeight ?? 50;
        const aiWeight = role.scoring?.aiWeight ?? 50;
        const total = statisticalWeight + aiWeight;
        const normalizedStat = Math.round((statisticalWeight / total) * 100);
        const normalizedAi = Math.round((aiWeight / total) * 100);

        content.innerHTML = `
            <div class="role-info-grid">
                <div class="info-item" style="grid-column: 1 / -1;">
                    <div class="info-label">Description</div>
                    <div class="info-value">${escapeHtml(role.description || 'No description provided')}</div>
                </div>

                ${role.department ? `
                <div class="info-item">
                    <div class="info-label">Department</div>
                    <div class="info-value">${escapeHtml(role.department)}</div>
                </div>
                ` : ''}

                <div class="info-item" style="grid-column: 1 / -1;">
                    <div class="info-label">Required Skills</div>
                    <div class="info-value skills-container">${skillsList}</div>
                </div>

                <div class="info-item">
                    <div class="info-label">Experience Required</div>
                    <div class="info-value">${expRange}</div>
                </div>

                <div class="info-item">
                    <div class="info-label">Education Required</div>
                    <div class="info-value">${eduInfo}</div>
                </div>

                <div class="info-item" style="grid-column: 1 / -1;">
                    <div class="info-label">Keywords</div>
                    <div class="info-value">${keywordsList}</div>
                </div>

                <div class="info-item">
                    <div class="info-label">Shortlist Threshold</div>
                    <div class="info-value">${shortlistThreshold}%</div>
                </div>

                <div class="info-item">
                    <div class="info-label">Auto-Reject Threshold</div>
                    <div class="info-value">${autoRejectThreshold}%</div>
                </div>

                <div class="info-item" style="grid-column: 1 / -1;">
                    <div class="info-label">Score Blend Weights</div>
                    <div class="info-value">
                        <div style="display: flex; align-items: center; gap: 16px; flex-wrap: wrap;">
                            <div style="display: flex; align-items: center; gap: 8px;">
                                <span style="font-weight: 500;">Statistical:</span>
                                <span class="badge badge-primary" style="font-size: 0.9rem; padding: 4px 12px;">${normalizedStat}%</span>
                            </div>
                            <div style="display: flex; align-items: center; gap: 8px;">
                                <span style="font-weight: 500;">AI:</span>
                                <span class="badge badge-success" style="font-size: 0.9rem; padding: 4px 12px;">${normalizedAi}%</span>
                            </div>
                            <span style="color: var(--text-muted); font-size: 0.85rem;">
                                (Raw: ${statisticalWeight}/${aiWeight})
                            </span>
                        </div>
                    </div>
                </div>

                <div class="info-item">
                    <div class="info-label">Created</div>
                    <div class="info-value">${new Date(role.createdAt || Date.now()).toLocaleDateString()}</div>
                </div>

                ${role.updatedAt && role.updatedAt !== role.createdAt ? `
                <div class="info-item">
                    <div class="info-label">Last Updated</div>
                    <div class="info-value">${new Date(role.updatedAt).toLocaleDateString()}</div>
                </div>
                ` : ''}
            </div>
        `;
    }

    // Load resumes for this role
    function loadResumes(roleId, filter = 'all') {
        currentFilter = filter;
        const allResumes = ResumeManager.getAll();

        // Validate array
        if (!Array.isArray(allResumes)) {
            displayResumes([]);
            return;
        }

        // Filter resumes for this role
        let roleResumes = allResumes.filter(resume =>
            resume && (resume.roleId === roleId || resume.evaluations?.[roleId])
        );

        // Apply status filter
        if (filter !== 'all') {
            roleResumes = roleResumes.filter(resume =>
                resume.evaluations?.[roleId]?.status === filter
            );
        }

        // Sort by score (descending) to match navigation order
        roleResumes.sort((a, b) => {
            const scoreA = a.evaluations?.[roleId]?.score || 0;
            const scoreB = b.evaluations?.[roleId]?.score || 0;
            return scoreB - scoreA;
        });

        displayResumes(roleResumes);
        updateTabs(roleId, filter);
    }

    // Update tab counts and active state
    function updateTabs(roleId, activeFilter) {
        const allResumes = ResumeManager.getAll();
        const roleResumes = allResumes.filter(resume => {
            return resume.roleId === roleId || (resume.evaluations && resume.evaluations[roleId]);
        });

        const counts = {
            all: roleResumes.length,
            pending: roleResumes.filter(r => r.evaluations?.[roleId]?.status === 'pending' || !r.evaluations?.[roleId]).length,
            shortlisted: roleResumes.filter(r => r.evaluations?.[roleId]?.status === 'shortlisted').length,
            rejected: roleResumes.filter(r => r.evaluations?.[roleId]?.status === 'rejected').length
        };

        // Update tab counts and active state
        ['all', 'pending', 'shortlisted', 'rejected'].forEach(filter => {
            const tab = document.querySelector(`[data-filter="${filter}"]`);
            if (tab) {
                const countSpan = tab.querySelector('.filter-count');
                if (countSpan) {
                    countSpan.textContent = counts[filter];
                }

                if (filter === activeFilter) {
                    tab.classList.add('active');
                } else {
                    tab.classList.remove('active');
                }
            }
        });
    }

    // Display resumes in clean table format with virtual scrolling
    function displayResumes(resumes) {
        const container = document.getElementById('roleResumesGrid');

        // Empty state
        if (!resumes || !Array.isArray(resumes) || resumes.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.3">
                        <path d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                    <h3 style="margin-top: var(--space-4); color: var(--gray-700);">No resumes yet</h3>
                    <p style="color: var(--gray-500); margin-top: var(--space-2);">Upload resumes to start screening candidates for this role</p>
                </div>
            `;
            return;
        }

        // Store resumes for scroll handler
        virtualScrollState.currentResumes = resumes;

        // For small lists (<50 items), render all without virtual scrolling
        if (resumes.length < 50) {
            const tableHTML = `
                <div class="table-container">
                    <table class="resumes-table">
                        <thead>
                            <tr>
                                <th>Candidate</th>
                                <th>Score</th>
                                <th>Status</th>
                                <th>Experience Quality</th>
                                <th>AI Recommendation</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${resumes.map(resume => createResumeRow(resume)).filter(row => row).join('')}
                        </tbody>
                    </table>
                </div>
            `;
            container.innerHTML = tableHTML;
            attachRowEventListeners();
            return;
        }

        // Virtual scrolling for large lists (50+ items)
        const totalRows = resumes.length;
        const tableContainerEl = container.querySelector('.table-container') || container;

        // Get current scroll position if container exists
        const currentScrollTop = tableContainerEl.scrollTop || 0;
        virtualScrollState.scrollTop = currentScrollTop;

        // Calculate container height from the element
        virtualScrollState.containerHeight = tableContainerEl.clientHeight || 600;

        // Calculate visible rows
        const visibleRows = Math.ceil(virtualScrollState.containerHeight / virtualScrollState.rowHeight);
        const startIdx = Math.floor(virtualScrollState.scrollTop / virtualScrollState.rowHeight);
        const endIdx = Math.min(startIdx + visibleRows + virtualScrollState.buffer, totalRows);
        const renderStartIdx = Math.max(0, startIdx - virtualScrollState.buffer);

        // Only render visible rows
        const visibleResumes = resumes.slice(renderStartIdx, endIdx);

        // Calculate heights for virtual scrolling
        const totalHeight = totalRows * virtualScrollState.rowHeight;
        const offsetY = renderStartIdx * virtualScrollState.rowHeight;

        // Create virtual table with proper height
        const tableHTML = `
            <div class="table-container" style="max-height: 70vh; overflow-y: auto;" data-virtual-scroll="true">
                <table class="resumes-table">
                    <thead style="position: sticky; top: 0; z-index: 10; background: var(--bg-primary, #fff);">
                        <tr>
                            <th>Candidate</th>
                            <th>Score</th>
                            <th>Status</th>
                            <th>Experience Quality</th>
                            <th>AI Recommendation</th>
                            <th>Actions</th>
                        </tr>
                    </thead>
                </table>
                <div style="height: ${totalHeight}px; position: relative;">
                    <table class="resumes-table" style="position: absolute; top: 0; left: 0; width: 100%;">
                        <tbody style="transform: translateY(${offsetY}px);">
                            ${visibleResumes.map(resume => createResumeRow(resume)).filter(row => row).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;

        container.innerHTML = tableHTML;

        // Attach scroll listener for virtual scrolling
        const scrollContainer = container.querySelector('.table-container[data-virtual-scroll]');
        if (scrollContainer) {
            // Remove old listener if exists
            scrollContainer.removeEventListener('scroll', handleVirtualScroll);
            // Restore scroll position
            scrollContainer.scrollTop = currentScrollTop;
            // Add new listener
            scrollContainer.addEventListener('scroll', handleVirtualScroll);
        }

        // Attach event listeners to visible rows
        attachRowEventListeners();
    }

    // Handle virtual scroll events
    function handleVirtualScroll(e) {
        // Debounce scroll updates for performance
        if (handleVirtualScroll.timeout) {
            clearTimeout(handleVirtualScroll.timeout);
        }

        handleVirtualScroll.timeout = setTimeout(() => {
            virtualScrollState.scrollTop = e.target.scrollTop;

            // Re-render with updated scroll position
            displayResumes(virtualScrollState.currentResumes);
        }, 16); // ~60fps
    }

    // Create resume table row HTML - Clean and simple
    function createResumeRow(resume) {
        // Validate resume
        if (!resume || !resume.id) {
            return '';
        }

        // Get evaluation data
        const evaluation = resume.evaluations?.[currentRoleId];
        const score = evaluation?.score || 0;
        const status = evaluation?.status || 'pending';
        const breakdown = evaluation?.scoreBreakdown;

        // Status classes and text
        const statusClass = `status-${status}`;
        const statusLabels = {
            'shortlisted': 'Shortlisted',
            'rejected': 'Rejected',
            'pending': 'Pending Review'
        };
        const statusText = statusLabels[status] || 'Pending';

        // Score class
        const scoreClass = score >= 70 ? 'score-high' : score >= 40 ? 'score-medium' : 'score-low';

        // Candidate name with fallbacks
        const candidateName = resume.candidate?.name || resume.fileName || `Resume ${resume.id.slice(-8)}`;
        const candidateEmail = resume.candidate?.email || '';

        // Processing status indicator
        const processingStatus = resume.processingStatus || evaluation?.processingStatus;
        const processingError = resume.processingError;
        let processingBadge = '';

        if (processingStatus === 'failed') {
            processingBadge = `<div class="processing-badge processing-failed" title="${escapeHtml(processingError || 'AI analysis failed')}">
                <svg class="error-icon" width="12" height="12" viewBox="0 0 20 20" fill="currentColor">
                    <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clip-rule="evenodd"/>
                </svg>
                Failed
            </div>`;
        } else if (processingStatus === 'pending' || processingStatus === 'processing') {
            processingBadge = `<div class="processing-badge" title="AI analysis in progress">
                <svg class="spinner" width="12" height="12" viewBox="0 0 24 24" fill="none">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" stroke-dasharray="31.4 31.4" opacity="0.25"/>
                    <path d="M12 2a10 10 0 0110 10" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
                </svg>
                Processing...
            </div>`;
        }

        // AI blend info
        let blendInfo = '';
        if (breakdown?.aiScore != null) {
            const blendPercent = Math.round((breakdown.blendWeight || 0) * 100);
            const statPercent = 100 - blendPercent;
            blendInfo = `<div class="score-blend-badge" title="Statistical: ${Math.round(breakdown.statisticalScore || 0)} (${statPercent}%) + AI: ${Math.round(breakdown.aiScore)} (${blendPercent}%)">${statPercent}% Rule + ${blendPercent}% AI</div>`;
        } else if (processingBadge) {
            blendInfo = processingBadge;
        }

        // Experience Quality Assessment from AI (already in 0-100 format from Claude)
        let experienceQuality = resume.aiAnalysis?.experienceQuality?.score || 0;
        const experienceNote = resume.aiAnalysis?.experienceQuality?.reasoning || ''; // Fixed: 'reasoning' not 'note'

        // Validate and cap score (AI returns 0-100, but safeguard against edge cases)
        if (experienceQuality < 0) {
            experienceQuality = 0;
        } else if (experienceQuality > 100) {
            experienceQuality = 100;
        }
        // Round to whole number for clean display
        experienceQuality = Math.round(experienceQuality);

        // Color coding based on percentage (0-100 scale) - same as Score column
        const experienceClass = experienceQuality >= 80 ? 'score-high'
                              : experienceQuality >= 50 ? 'score-medium'
                              : 'score-low';

        const experienceHtml = experienceQuality > 0
            ? `<div class="experience-quality-score ${experienceClass}" title="${escapeHtml(experienceNote)}">${experienceQuality}%</div>`
            : (processingStatus === 'pending' || processingStatus === 'processing')
                ? '<span class="text-muted" style="font-size: 0.75rem;">Processing...</span>'
                : '<span class="text-muted" style="font-size: 0.75rem;">Not scored</span>';

        // AI Recommendation
        const aiRecommendation = resume.aiAnalysis?.recommendation?.action || '';
        const aiReasoning = resume.aiAnalysis?.recommendation?.reasoning || '';

        // Map recommendation values to friendly labels and colors
        const recommendationMap = {
            'strong_recommend': { label: 'Strong Recommend', class: 'recommendation-strong', icon: '⭐' },
            'recommend': { label: 'Recommend', class: 'recommendation-good', icon: '👍' },
            'consider': { label: 'Consider', class: 'recommendation-maybe', icon: '🤔' },
            'screen_call': { label: 'Screen Call', class: 'recommendation-screen', icon: '📞' },
            'reject': { label: 'Reject', class: 'recommendation-reject', icon: '❌' }
        };

        const recommendation = recommendationMap[aiRecommendation] || null;
        const recommendationHtml = recommendation
            ? `<div class="ai-recommendation-badge ${recommendation.class}" title="${escapeHtml(aiReasoning)}">
                <span class="recommendation-icon">${recommendation.icon}</span>
                <span class="recommendation-label">${recommendation.label}</span>
               </div>`
            : (processingStatus === 'pending' || processingStatus === 'processing')
                ? '<span class="text-muted" style="font-size: 0.75rem;">Processing...</span>'
                : '<span class="text-muted" style="font-size: 0.75rem;">Not available</span>';

        return `
            <tr class="resume-row" data-resume-id="${resume.id}">
                <td class="candidate-cell">
                    <div class="candidate-info">
                        <div class="candidate-name">${escapeHtml(candidateName)}</div>
                        ${candidateEmail ? `<div class="candidate-email">
                            <svg width="12" height="12" viewBox="0 0 20 20" fill="currentColor" opacity="0.5">
                                <path d="M2.003 5.884L10 9.882l7.997-3.998A2 2 0 0016 4H4a2 2 0 00-1.997 1.884z"/>
                                <path d="M18 8.118l-8 4-8-4V14a2 2 0 002 2h12a2 2 0 002-2V8.118z"/>
                            </svg>
                            ${escapeHtml(candidateEmail)}
                        </div>` : ''}
                    </div>
                </td>
                <td class="score-cell">
                    <div class="score-wrapper">
                        <span class="score-badge ${scoreClass}">${Math.round(score)}%</span>
                        ${blendInfo}
                    </div>
                </td>
                <td class="status-cell">
                    <span class="status-badge ${statusClass}">${statusText}</span>
                </td>
                <td class="experience-quality-cell">
                    ${experienceHtml}
                </td>
                <td class="ai-recommendation-cell">
                    ${recommendationHtml}
                </td>
                <td class="actions-cell">
                    <div class="action-buttons">
                        <button class="btn-icon view-resume-btn" data-resume-id="${resume.id}" title="View details">
                            <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
                                <path d="M10 12a2 2 0 100-4 2 2 0 000 4z"/>
                                <path fill-rule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clip-rule="evenodd"/>
                            </svg>
                        </button>
                        <button class="btn-icon reanalyze-resume-btn" data-resume-id="${resume.id}" title="Re-analyze with AI">
                            <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
                                <path fill-rule="evenodd" d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.057a1 1 0 011.276.61A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0v-2.101a7.002 7.002 0 01-11.601-2.566 1 1 0 01.61-1.276z" clip-rule="evenodd"/>
                            </svg>
                        </button>
                        ${processingStatus === 'failed' ? `
                            <button class="btn-icon btn-icon-warning retry-ai-btn" data-resume-id="${resume.id}" title="Retry AI analysis">
                                <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
                                    <path fill-rule="evenodd" d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.057a1 1 0 011.276.61A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0v-2.101a7.002 7.002 0 01-11.601-2.566 1 1 0 01.61-1.276z" clip-rule="evenodd"/>
                                    <circle cx="10" cy="10" r="2" fill="currentColor" opacity="0.6"/>
                                </svg>
                            </button>
                        ` : ''}
                        ${status === 'pending' ? `
                            <button class="btn-icon btn-icon-success shortlist-btn" data-resume-id="${resume.id}" title="Shortlist">
                                <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
                                    <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/>
                                </svg>
                            </button>
                            <button class="btn-icon btn-icon-danger reject-btn" data-resume-id="${resume.id}" title="Reject">
                                <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
                                    <path fill-rule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clip-rule="evenodd"/>
                                </svg>
                            </button>
                        ` : ''}
                        <button class="btn-icon btn-icon-danger delete-resume-btn" data-resume-id="${resume.id}" title="Delete resume">
                            <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
                                <path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clip-rule="evenodd"/>
                            </svg>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }

    // Attach event listeners to resume table rows
    function attachRowEventListeners() {
        // Candidate name click - view details
        document.querySelectorAll('.candidate-name').forEach(name => {
            name.addEventListener('click', (e) => {
                const row = e.currentTarget.closest('.resume-row');
                const resumeId = row.dataset.resumeId;
                ResumeViewUI.showDetail(resumeId, currentRoleId, true); // Scroll to top
            });
        });

        // View buttons
        document.querySelectorAll('.view-resume-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const resumeId = e.currentTarget.dataset.resumeId;
                ResumeViewUI.showDetail(resumeId, currentRoleId, true); // Scroll to top
            });
        });

        // Re-analyze buttons
        document.querySelectorAll('.reanalyze-resume-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const resumeId = e.currentTarget.dataset.resumeId;
                await reanalyzeResume(resumeId);
            });
        });

        // Retry AI buttons (for failed resumes)
        document.querySelectorAll('.retry-ai-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const resumeId = e.currentTarget.dataset.resumeId;

                try {
                    App.showToast('Retrying AI analysis...', 'info');

                    // Start background processing (don't await - let it run in background)
                    ResumeManager.processAIInBackground(resumeId, currentRoleId);

                    // Immediately refresh UI to show spinner
                    loadResumes(currentRoleId, currentFilter);
                    updateStatistics(currentRoleId);

                    // EventBus listeners will handle success/failure updates automatically
                } catch (error) {
                    App.showToast('Retry failed: ' + error.message, 'error');
                }
            });
        });

        // Shortlist buttons
        document.querySelectorAll('.shortlist-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const resumeId = e.currentTarget.dataset.resumeId;
                handleDecision(resumeId, 'shortlisted');
            });
        });

        // Reject buttons
        document.querySelectorAll('.reject-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const resumeId = e.currentTarget.dataset.resumeId;
                handleDecision(resumeId, 'rejected');
            });
        });

        // Delete buttons
        document.querySelectorAll('.delete-resume-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const resumeId = e.currentTarget.dataset.resumeId;
                await handleDeleteResume(resumeId);
            });
        });
    }

    // Handle resume decision
    async function handleDecision(resumeId, decision) {
        const resume = ResumeManager.get(resumeId);
        if (!resume) return;

        // Update evaluation
        if (!resume.evaluations) resume.evaluations = {};
        if (!resume.evaluations[currentRoleId]) resume.evaluations[currentRoleId] = {};

        resume.evaluations[currentRoleId].status = decision;
        resume.evaluations[currentRoleId].decidedAt = Date.now();

        await ResumeManager.update(resumeId, resume);

        App.showToast(`Resume ${decision}`, 'success');

        // Refresh view
        loadResumes(currentRoleId, currentFilter);
        updateStatistics(currentRoleId);
    }

    // Handle delete resume
    async function handleDeleteResume(resumeId) {
        const resume = ResumeManager.get(resumeId);
        if (!resume) return;

        const candidateName = resume.candidate?.name || resume.fileName || 'this resume';

        if (!confirm(`Are you sure you want to delete "${candidateName}"?\n\nThis action cannot be undone.`)) {
            return;
        }

        try {
            await ResumeManager.remove(resumeId);
            App.showToast('Resume deleted successfully', 'success');

            // Refresh view
            loadResumes(currentRoleId, currentFilter);
            updateStatistics(currentRoleId);
        } catch (error) {
            App.showToast('Failed to delete resume', 'error');
        }
    }

    // Re-analyze single resume
    async function reanalyzeResume(resumeId) {
        try {
            // Show non-blocking toast
            App.showToast('🤖 Re-analyzing with AI...', 'info');

            // Start re-analysis in background (non-blocking)
            ResumeManager.reanalyzeWithAI(resumeId).catch(error => {
                App.showToast('Re-analysis failed: ' + error.message, 'error');
            });

            // Immediately refresh view to show processing status
            loadResumes(currentRoleId, currentFilter);
            updateStatistics(currentRoleId);

            // EventBus listeners will automatically update UI when complete
        } catch (error) {
            App.showToast('Re-analysis failed: ' + error.message, 'error');
        }
    }

    // Update statistics
    function updateStatistics(roleId) {
        const allResumes = ResumeManager.getAll();
        const roleResumes = allResumes.filter(resume => {
            return resume.roleId === roleId || (resume.evaluations && resume.evaluations[roleId]);
        });

        const stats = {
            total: roleResumes.length,
            pending: 0,
            shortlisted: 0,
            rejected: 0
        };

        roleResumes.forEach(resume => {
            const evaluation = resume.evaluations && resume.evaluations[roleId];
            const status = evaluation ? evaluation.status : 'pending';

            if (status === 'shortlisted') stats.shortlisted++;
            else if (status === 'rejected') stats.rejected++;
            else stats.pending++;
        });

        document.getElementById('statTotal').textContent = stats.total;
        document.getElementById('statPending').textContent = stats.pending;
        document.getElementById('statShortlisted').textContent = stats.shortlisted;
        document.getElementById('statRejected').textContent = stats.rejected;
    }

    // Handle file upload
    async function handleFileUpload(files, roleId) {
        if (!files || files.length === 0) return;

        const role = RoleManager.get(roleId);
        if (!role) {
            App.showToast('Role not found', 'error');
            return;
        }

        // ====================
        // PHASE 1: Quick Parse & Save (SEQUENTIAL to avoid race conditions)
        // ====================
        // Create progress modal
        const progressModal = createUploadProgressModal(files.length);
        document.body.appendChild(progressModal);

        const successfulResumes = [];
        const failedUploads = [];

        // Process files SEQUENTIALLY to avoid localStorage race conditions
        for (let i = 0; i < files.length; i++) {
            const file = files[i];

            updateUploadProgress(progressModal, {
                current: i + 1,
                total: files.length,
                fileName: file.name,
                stage: 'parsing'
            });

            try {
                const resume = await ResumeManager.addQuick(file, roleId);
                successfulResumes.push(resume);

                updateUploadProgress(progressModal, {
                    current: i + 1,
                    total: files.length,
                    fileName: file.name,
                    stage: 'success'
                });
            } catch (error) {
                failedUploads.push({ error: true, fileName: file.name, message: error.message });

                updateUploadProgress(progressModal, {
                    current: i + 1,
                    total: files.length,
                    fileName: file.name,
                    stage: 'error',
                    error: error.message
                });
            }

            // Small delay to show feedback
            await new Promise(r => setTimeout(r, 100));
        }

        // Update to show AI processing starting
        updateUploadProgress(progressModal, {
            current: files.length,
            total: files.length,
            fileName: 'Starting AI analysis...',
            stage: 'ai-starting'
        });

        // Show immediate feedback
        if (failedUploads.length === 0) {
            App.showToast(`✓ Uploaded ${successfulResumes.length} resume(s)!`, 'success');
        } else {
            const failedNames = failedUploads.map(f => f.fileName).join(', ');
            App.showToast(`Uploaded ${successfulResumes.length}, ${failedUploads.length} failed (${failedNames})`, 'warning', {
                duration: 8000
            });
        }

        // Refresh view immediately - resumes appear right away
        loadResumes(roleId, currentFilter);
        updateStatistics(roleId);

        // ====================
        // PHASE 2: AI Analysis Queue (BACKGROUND)
        // ====================
        if (successfulResumes.length > 0) {
            const resumeIds = successfulResumes.map(r => r.id);

            // Start background processing (non-blocking)
            // Event listeners are already registered in setupEventListeners(), so UI will update automatically
            ResumeManager.processQueueInBackground(resumeIds, roleId).then(() => {
                App.showToast('✓ AI analysis completed for all resumes!', 'success');
                loadResumes(roleId, currentFilter);
                updateStatistics(roleId);
            }).catch(error => {
                App.showToast('⚠️ AI analysis encountered errors. Check failed resumes.', 'warning');
                loadResumes(roleId, currentFilter);
            });
        }

        // Auto-close modal after 2 seconds
        setTimeout(() => progressModal.remove(), 2000);
    }

    // Create upload progress modal
    function createUploadProgressModal(totalFiles) {
        const modal = document.createElement('div');
        modal.id = 'uploadProgressModal';
        modal.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0, 0, 0, 0.5);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 10000;
        `;
        modal.innerHTML = `
            <div style="background: white; border-radius: 8px; padding: 24px; min-width: 500px; max-width: 600px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
                <h3 style="margin: 0 0 16px 0; color: #333;">Uploading Resumes</h3>
                <div id="uploadProgressBar" style="height: 8px; background: #e0e0e0; border-radius: 4px; margin: 16px 0; overflow: hidden;">
                    <div id="uploadProgressFill" style="height: 100%; width: 0%; background: #4CAF50; border-radius: 4px; transition: width 0.3s;"></div>
                </div>
                <div id="uploadProgressText" style="margin: 8px 0; color: #666; font-size: 14px;">Processing 0 of ${totalFiles} files...</div>
                <div id="uploadProgressDetails" style="margin-top: 16px; max-height: 200px; overflow-y: auto; font-size: 0.9em; border-top: 1px solid #e0e0e0; padding-top: 8px;"></div>
            </div>
        `;
        return modal;
    }

    // Update progress modal
    function updateUploadProgress(modal, { current, total, fileName, stage, error }) {
        const progressBar = modal.querySelector('#uploadProgressFill');
        const progressText = modal.querySelector('#uploadProgressText');
        const progressDetails = modal.querySelector('#uploadProgressDetails');

        // Update bar
        const percent = Math.round((current / total) * 100);
        progressBar.style.width = percent + '%';

        // Update text
        let stageText = '';
        switch (stage) {
            case 'parsing': stageText = 'Parsing...'; break;
            case 'success': stageText = '✓ Success'; break;
            case 'error': stageText = '✗ Failed'; break;
            case 'ai-starting': stageText = 'Starting AI analysis...'; break;
        }
        progressText.textContent = `${stageText} ${current} of ${total} files`;

        // Add detail row
        const detailRow = document.createElement('div');
        detailRow.style.cssText = 'padding: 8px 0; border-bottom: 1px solid #f0f0f0;';

        let icon = '', color = '';
        switch (stage) {
            case 'success': icon = '✓'; color = '#4CAF50'; break;
            case 'error': icon = '✗'; color = '#f44336'; break;
            case 'parsing': icon = '⋯'; color = '#2196F3'; break;
            case 'ai-starting': icon = '🤖'; color = '#9C27B0'; break;
        }

        detailRow.innerHTML = `
            <span style="color: ${color}; font-weight: bold; margin-right: 8px; font-size: 16px;">${icon}</span>
            <span style="color: #333; font-size: 14px;">${escapeHtml(fileName)}</span>
            ${error ? `<div style="color: #f44336; font-size: 0.85em; margin-left: 28px; margin-top: 4px;">${escapeHtml(error)}</div>` : ''}
        `;

        progressDetails.appendChild(detailRow);
        progressDetails.scrollTop = progressDetails.scrollHeight;
    }

    // Bulk re-analyze all resumes for this role
    async function bulkReanalyzeRole() {
        const allResumes = ResumeManager.getAll();
        const roleResumes = allResumes.filter(resume => {
            return resume.roleId === currentRoleId || (resume.evaluations && resume.evaluations[currentRoleId]);
        });

        if (roleResumes.length === 0) {
            App.showToast('No resumes to re-analyze', 'warning');
            return;
        }

        if (!confirm(`Re-analyze ${roleResumes.length} resume(s) for this role?\n\nProcessing will happen in the background with batching to prevent timeouts.`)) {
            return;
        }

        // Show non-blocking toast
        App.showToast(`🤖 Starting re-analysis of ${roleResumes.length} resume(s)...`, 'info');

        // Immediately refresh to show processing badges will be set by the batched function
        loadResumes(currentRoleId, currentFilter);
        updateStatistics(currentRoleId);

        // Use batched background processing (same as bulk upload)
        const resumeIds = roleResumes.map(r => r.id);

        try {
            // This will handle batching, concurrency, and status updates
            const result = await ResumeManager.reanalyzeMultipleInBackground(resumeIds, currentRoleId);

            // Show completion toast
            if (result.failed === 0) {
                App.showToast(`✓ Re-analyzed ${result.completed} resume(s) successfully!`, 'success');
            } else {
                App.showToast(`Re-analyzed ${result.completed} resume(s), ${result.failed} failed`, 'warning');
            }

            // Final refresh
            loadResumes(currentRoleId, currentFilter);
            updateStatistics(currentRoleId);
        } catch (error) {
            App.showToast('Re-analysis failed: ' + error.message, 'error');
        }
    }

    // HTML escape utility
    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Initialize event listeners
    function init() {
        // Prevent multiple initializations
        if (initialized) {
            return;
        }

        // Back button
        document.getElementById('roleDetailBackBtn').addEventListener('click', () => {
            App.showDashboard();
        });

        // Edit role button
        document.getElementById('editRoleBtn').addEventListener('click', () => {
            if (currentRoleId) {
                App.showRoleEditor(currentRoleId);
            }
        });

        // Upload button
        document.getElementById('uploadResumeBtn').addEventListener('click', () => {
            document.getElementById('roleResumeUpload').click();
        });

        // File input change
        document.getElementById('roleResumeUpload').addEventListener('change', (e) => {
            if (e.target.files.length > 0 && currentRoleId) {
                // Convert FileList to Array to prevent reference issues when input is cleared
                const filesArray = Array.from(e.target.files);
                e.target.value = ''; // Reset input immediately
                handleFileUpload(filesArray, currentRoleId);
            }
        });

        // Bulk re-analyze button
        document.getElementById('bulkReanalyzeRoleBtn').addEventListener('click', bulkReanalyzeRole);

        // Download report button
        document.getElementById('downloadReportBtn').addEventListener('click', () => {
            if (currentRoleId) {
                const role = RoleManager.get(currentRoleId);
                if (role) {
                    const fileName = ResumeManager.exportDetailedReport(currentRoleId, role.name);
                    App.showToast(`Report downloaded: ${fileName}`, 'success');
                }
            }
        });

        // Filter tabs
        document.querySelectorAll('.filter-tab').forEach(tab => {
            tab.addEventListener('click', (e) => {
                const filter = e.currentTarget.dataset.filter;
                if (currentRoleId) {
                    loadResumes(currentRoleId, filter);
                }
            });
        });

        initialized = true;
    }

    // Public API
    return {
        init,
        show
    };
})();

// Make available globally
window.RoleDetailUI = RoleDetailUI;
