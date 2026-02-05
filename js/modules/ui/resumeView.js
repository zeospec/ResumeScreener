/* ==========================================================================
   Resume Screener - Resume View UI Module
   Resume upload, screening, and detail views
   ========================================================================== */

const ResumeViewUI = (function () {
    'use strict';

    let currentRoleId = null;
    let currentResumeId = null;
    let initialized = false;

    // Helper function to clone element to remove all event listeners
    function cleanElement(elementId) {
        const element = document.getElementById(elementId);
        if (!element) return null;

        const newElement = element.cloneNode(true);
        element.parentNode.replaceChild(newElement, element);
        return newElement;
    }

    // Show resume screening view
    function showScreening(roleId = null) {
        currentRoleId = roleId;
        populateRoleSelect();

        if (roleId) {
            document.getElementById('screeningRoleSelect').value = roleId;
        }

        loadResumeQueue();
    }

    // Populate role select dropdown
    function populateRoleSelect() {
        const select = document.getElementById('screeningRoleSelect');
        const roles = RoleManager.getAll();

        select.innerHTML = '<option value="">Select a role...</option>' +
            roles.map(role =>
                `<option value="${role.id}">${DashboardUI.escapeHtml(role.name)}</option>`
            ).join('');
    }

    // Load resume queue
    async function loadResumeQueue() {
        const container = document.getElementById('resumeQueue');
        const countBadge = document.getElementById('queueCount');

        if (!container) return;

        let resumes;
        if (currentRoleId) {
            resumes = ResumeManager.getAll().filter(r => {
                // Show resumes that haven't been decided for this role
                const evaluation = r.evaluations?.[currentRoleId];
                return !evaluation || evaluation.status === 'pending';
            });
        } else {
            resumes = ResumeManager.getAll();
        }

        if (countBadge) {
            countBadge.textContent = `${resumes.length} resume${resumes.length !== 1 ? 's' : ''}`;
        }

        if (resumes.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <svg width="48" height="48" viewBox="0 0 48 48" fill="currentColor" opacity="0.3">
                        <path d="M12 6h18l6 6v30H12V6zm16 2H14v32h20V14h-6V8z"/>
                    </svg>
                    <p>No resumes to screen</p>
                    <span>Upload PDF resumes to start screening</span>
                </div>
            `;
            return;
        }

        // Score resumes if role is selected (async now)
        let scoredResumes = resumes;
        if (currentRoleId) {
            const role = RoleManager.get(currentRoleId);
            const adjustments = Learner.getLearningAdjustments(currentRoleId);

            // Score resumes asynchronously
            const scoringPromises = resumes.map(async resume => {
                let evaluation = resume.evaluations?.[currentRoleId];

                if (!evaluation || evaluation.status === 'pending') {
                    const result = await Scorer.calculateScore(resume, role, adjustments);
                    const summary = SkillMatcher.getMatchSummary(
                        SkillMatcher.findSkills(resume.rawText || '', role.criteria.skills)
                    );

                    evaluation = {
                        score: result.score,
                        scoreBreakdown: result.breakdown,
                        matchedSkills: summary.matched.map(s => s.name),
                        missingSkills: summary.missing.map(s => s.name),
                        status: 'pending'
                    };

                    // Save evaluation
                    ResumeManager.addEvaluation(resume.id, currentRoleId, evaluation);
                }

                return { ...resume, currentEvaluation: evaluation };
            });

            // Wait for all scoring to complete
            scoredResumes = await Promise.all(scoringPromises);
            scoredResumes.sort((a, b) => (b.currentEvaluation?.score || 0) - (a.currentEvaluation?.score || 0));
        }

        container.innerHTML = scoredResumes.map(resume => {
            const evaluation = resume.currentEvaluation || {};
            const score = evaluation.score || 0;
            const category = Scorer.getScoreCategory(score);

            return `
                <div class="resume-card" data-resume-id="${resume.id}">
                    <div class="resume-card-header">
                        <span class="resume-card-name" data-action="view">
                            ${DashboardUI.escapeHtml(resume.candidate?.name || resume.fileName)}
                        </span>
                        <div class="resume-card-score">
                            ${currentRoleId ? `
                                <div class="score-bar">
                                    <div class="score-bar-fill ${category}" style="width: ${score}%"></div>
                                </div>
                                <span class="score-badge ${category}">${Math.round(score)}</span>
                            ` : ''}
                        </div>
                    </div>
                    ${currentRoleId ? `
                        <div class="resume-card-skills">
                            ${(evaluation.matchedSkills || []).slice(0, 5).map(skill =>
                `<span class="skill-tag matched">&#10003; ${DashboardUI.escapeHtml(skill)}</span>`
            ).join('')}
                            ${(evaluation.missingSkills || []).slice(0, 3).map(skill =>
                `<span class="skill-tag missing">&#10007; ${DashboardUI.escapeHtml(skill)}</span>`
            ).join('')}
                        </div>
                    ` : ''}
                    <div class="resume-card-actions">
                        ${currentRoleId ? `
                            <button class="btn btn-success btn-sm" data-action="shortlist">Shortlist</button>
                            <button class="btn btn-danger btn-sm" data-action="reject">Reject</button>
                        ` : `
                            <button class="btn btn-secondary btn-sm" data-action="view">View</button>
                            <button class="btn btn-danger btn-sm" data-action="delete">Delete</button>
                        `}
                    </div>
                </div>
            `;
        }).join('');

        // Add event listeners
        container.querySelectorAll('.resume-card').forEach(card => {
            const resumeId = card.dataset.resumeId;

            card.querySelector('[data-action="view"]')?.addEventListener('click', () => {
                showDetail(resumeId);
            });

            card.querySelector('[data-action="shortlist"]')?.addEventListener('click', () => {
                handleDecision(resumeId, 'shortlisted');
            });

            card.querySelector('[data-action="reject"]')?.addEventListener('click', () => {
                handleDecision(resumeId, 'rejected');
            });

            card.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
                if (confirm('Delete this resume?')) {
                    ResumeManager.remove(resumeId);
                    loadResumeQueue();
                }
            });
        });
    }

    // Handle shortlist/reject decision
    async function handleDecision(resumeId, decision, notes = '') {
        if (!currentRoleId) {
            App.showToast('Please select a role first', 'warning');
            return;
        }

        const resume = ResumeManager.get(resumeId);
        const evaluation = resume?.evaluations?.[currentRoleId];

        // Record decision for learning (async now)
        await Learner.recordDecision(resumeId, currentRoleId, decision, evaluation?.score || 0);

        // Update resume status
        ResumeManager.updateStatus(resumeId, currentRoleId, decision, notes);

        App.showToast(
            `Resume ${decision === 'shortlisted' ? 'shortlisted' : 'rejected'}`,
            decision === 'shortlisted' ? 'success' : 'error'
        );

        await loadResumeQueue();
        DashboardUI.updateStats();

        // Refresh detail view to show new status
        if (currentResumeId === resumeId) {
            showDetail(resumeId, currentRoleId);
        }
    }

    // Get resume navigation list for current role
    function getResumeListForNavigation() {
        if (!currentRoleId) {
            return ResumeManager.getAll();
        }

        // Get all resumes that have been evaluated for the current role
        const allResumes = ResumeManager.getAll().filter(r => {
            return r.evaluations && r.evaluations[currentRoleId];
        });

        // Sort by score (descending) if we have a role
        allResumes.sort((a, b) => {
            const scoreA = a.evaluations[currentRoleId]?.score || 0;
            const scoreB = b.evaluations[currentRoleId]?.score || 0;
            return scoreB - scoreA;
        });

        return allResumes;
    }

    // Get previous/next resume IDs
    function getNavigationResumeIds(currentId) {
        const resumes = getResumeListForNavigation();
        const currentIndex = resumes.findIndex(r => r.id === currentId);

        if (currentIndex === -1) {
            return { previousId: null, nextId: null };
        }

        const previousId = currentIndex > 0 ? resumes[currentIndex - 1].id : null;
        const nextId = currentIndex < resumes.length - 1 ? resumes[currentIndex + 1].id : null;

        return { previousId, nextId, currentIndex: currentIndex + 1, total: resumes.length };
    }

    // Show resume detail view
    function showDetail(resumeId, roleId = null, scrollToTop = false) {
        currentResumeId = resumeId;
        if (roleId) {
            currentRoleId = roleId;
        }

        const resume = ResumeManager.get(resumeId);

        if (!resume) {
            App.showToast('Resume not found', 'error');
            return;
        }

        // Update candidate name
        document.getElementById('candidateName').textContent =
            resume.candidate?.name || resume.fileName;

        // Update candidate info
        const infoContainer = document.getElementById('candidateInfo');

        // Build AI Recommendation badge if available
        const aiRecommendation = resume.aiAnalysis?.recommendation?.action || '';
        const aiReasoning = resume.aiAnalysis?.recommendation?.reasoning || '';

        const recommendationMap = {
            'strong_recommend': { label: 'Strong Recommend', class: 'recommendation-strong', icon: '⭐' },
            'recommend': { label: 'Recommend', class: 'recommendation-good', icon: '👍' },
            'consider': { label: 'Consider', class: 'recommendation-maybe', icon: '🤔' },
            'screen_call': { label: 'Screen Call', class: 'recommendation-screen', icon: '📞' },
            'reject': { label: 'Reject', class: 'recommendation-reject', icon: '❌' }
        };

        const recommendation = recommendationMap[aiRecommendation] || null;
        const aiRecommendationHtml = recommendation
            ? `<div class="info-item" style="grid-column: 1 / -1;">
                <span class="info-label">AI Recommendation:</span>
                <div class="ai-recommendation-badge ${recommendation.class}" title="${DashboardUI.escapeHtml(aiReasoning)}" style="display: inline-flex;">
                    <span class="recommendation-icon">${recommendation.icon}</span>
                    <span class="recommendation-label">${recommendation.label}</span>
                </div>
               </div>`
            : '';

        infoContainer.innerHTML = `
            ${resume.candidate?.email ? `
                <div class="info-item">
                    <span class="info-label">Email:</span>
                    <span class="info-value">${DashboardUI.escapeHtml(resume.candidate.email)}</span>
                </div>
            ` : ''}
            ${resume.candidate?.phone ? `
                <div class="info-item">
                    <span class="info-label">Phone:</span>
                    <span class="info-value">${DashboardUI.escapeHtml(resume.candidate.phone)}</span>
                </div>
            ` : ''}
            <div class="info-item">
                <span class="info-label">Experience:</span>
                <span class="info-value">${resume.extracted?.yearsExperience || 0} years</span>
            </div>
            <div class="info-item">
                <span class="info-label">Education:</span>
                <span class="info-value">${formatEducation(resume.extracted?.educationLevel)}</span>
            </div>
            ${resume.candidate?.linkedin ? `
                <div class="info-item">
                    <span class="info-label">LinkedIn:</span>
                    <span class="info-value">${DashboardUI.escapeHtml(resume.candidate.linkedin)}</span>
                </div>
            ` : ''}
            ${aiRecommendationHtml}
        `;

        // Show AI insights if available
        const detailContent = document.querySelector('#resumeDetailView .detail-content');
        const existingAISection = document.getElementById('aiInsightsSection');
        if (existingAISection) {
            existingAISection.remove();
        }

        if (resume.aiAnalysis) {
            const aiSection = buildAIInsightsSection(resume.aiAnalysis);
            // Insert after detail-grid
            const detailGrid = detailContent.querySelector('.detail-grid');
            detailGrid.insertAdjacentElement('afterend', aiSection);
        }

        // Update score and breakdown if role selected
        if (currentRoleId) {
            const evaluation = resume.evaluations?.[currentRoleId] || {};
            const score = evaluation.score || 0;

            document.getElementById('detailScore').textContent = Math.round(score);
            document.getElementById('detailScore').className =
                `score-badge-large ${Scorer.getScoreCategory(score)}`;

            const breakdown = evaluation.breakdown || evaluation.scoreBreakdown || {};

            let breakdownHTML = '';

            // Show blended score info if AI score available
            if (breakdown.aiScore !== undefined && breakdown.blendWeight !== undefined) {
                const statWeight = (1 - breakdown.blendWeight) * 100;
                const aiWeight = breakdown.blendWeight * 100;

                breakdownHTML += `
                    <div class="score-blend-info">
                        <div class="blend-label">
                            <span class="blend-icon">🎯</span>
                            <span>Blended Score: ${Math.round(statWeight)}% Statistical + ${Math.round(aiWeight)}% AI</span>
                        </div>
                    </div>
                    <div class="breakdown-item">
                        <div class="breakdown-header">
                            <span class="breakdown-label">Statistical Score</span>
                            <span class="breakdown-value">${Math.round(breakdown.statisticalScore || score)}</span>
                        </div>
                        <div class="score-bar">
                            <div class="score-bar-fill ${Scorer.getScoreCategory(breakdown.statisticalScore || score)}"
                                 style="width: ${breakdown.statisticalScore || score}%"></div>
                        </div>
                    </div>
                    <div class="breakdown-item">
                        <div class="breakdown-header">
                            <span class="breakdown-label">AI Score</span>
                            <span class="breakdown-value">${Math.round(breakdown.aiScore)}</span>
                        </div>
                        <div class="score-bar">
                            <div class="score-bar-fill ${Scorer.getScoreCategory(breakdown.aiScore)}"
                                 style="width: ${breakdown.aiScore}%"></div>
                        </div>
                    </div>
                    <hr style="margin: var(--space-4) 0; border: none; border-top: 1px solid var(--gray-200);">
                `;
            }

            breakdownHTML += `
                <div class="breakdown-item">
                    <div class="breakdown-header">
                        <span class="breakdown-label">Skills (50%)</span>
                        <span class="breakdown-value">${Math.round(breakdown.skillsScore || 0)}</span>
                    </div>
                    <div class="score-bar">
                        <div class="score-bar-fill ${Scorer.getScoreCategory(breakdown.skillsScore || 0)}"
                             style="width: ${breakdown.skillsScore || 0}%"></div>
                    </div>
                </div>
                <div class="breakdown-item">
                    <div class="breakdown-header">
                        <span class="breakdown-label">Experience (20%)</span>
                        <span class="breakdown-value">${Math.round(breakdown.experienceScore || 0)}</span>
                    </div>
                    <div class="score-bar">
                        <div class="score-bar-fill ${Scorer.getScoreCategory(breakdown.experienceScore || 0)}"
                             style="width: ${breakdown.experienceScore || 0}%"></div>
                    </div>
                </div>
                <div class="breakdown-item">
                    <div class="breakdown-header">
                        <span class="breakdown-label">Education (15%)</span>
                        <span class="breakdown-value">${Math.round(breakdown.educationScore || 0)}</span>
                    </div>
                    <div class="score-bar">
                        <div class="score-bar-fill ${Scorer.getScoreCategory(breakdown.educationScore || 0)}"
                             style="width: ${breakdown.educationScore || 0}%"></div>
                    </div>
                </div>
                <div class="breakdown-item">
                    <div class="breakdown-header">
                        <span class="breakdown-label">Keywords (15%)</span>
                        <span class="breakdown-value">${Math.round(breakdown.keywordsScore || 0)}</span>
                    </div>
                    <div class="score-bar">
                        <div class="score-bar-fill ${Scorer.getScoreCategory(breakdown.keywordsScore || 0)}"
                             style="width: ${breakdown.keywordsScore || 0}%"></div>
                    </div>
                </div>
                ${breakdown.learnedBoost ? `
                    <div class="breakdown-item">
                        <div class="breakdown-header">
                            <span class="breakdown-label">Learned Adjustment</span>
                            <span class="breakdown-value ${breakdown.learnedBoost >= 0 ? 'text-success' : 'text-danger'}">
                                ${breakdown.learnedBoost >= 0 ? '+' : ''}${Math.round(breakdown.learnedBoost)}
                            </span>
                        </div>
                    </div>
                ` : ''}
            `;

            document.getElementById('scoreBreakdown').innerHTML = breakdownHTML;

            // Update skills match
            // Check both new structure (breakdown.details.skills) and old structure (matchedSkills)
            const matched = breakdown.details?.skills?.matched || evaluation.matchedSkills || [];
            const missing = breakdown.details?.skills?.missing || evaluation.missingSkills || [];
            const role = RoleManager.get(currentRoleId);

            // Extract skill names with better handling
            const matchedNames = matched.map(s => {
                if (typeof s === 'string') return s;
                if (s && typeof s === 'object' && s.name) return s.name;
                return null;
            }).filter(Boolean);  // Remove nulls

            const missingNames = missing.map(s => {
                if (typeof s === 'string') return s;
                if (s && typeof s === 'object' && s.name) return s.name;
                return null;
            }).filter(Boolean);

            document.getElementById('skillsMatch').innerHTML = role.criteria.skills.map(skill => {
                const isMatched = matchedNames.includes(skill.name);
                return `
                    <div class="skill-match-item">
                        <div class="skill-match-icon ${isMatched ? 'matched' : 'missing'}">
                            ${isMatched ? '&#10003;' : '&#10007;'}
                        </div>
                        <div class="skill-match-info">
                            <div class="skill-match-name">${DashboardUI.escapeHtml(skill.name)}</div>
                            <div class="skill-match-weight">
                                Weight: ${skill.weight}% ${skill.required ? '(Required)' : ''}
                            </div>
                        </div>
                    </div>
                `;
            }).join('');
        } else {
            document.getElementById('detailScore').textContent = '-';
            document.getElementById('scoreBreakdown').innerHTML = '<p class="text-muted">Select a role to see score breakdown</p>';

            // Show all extracted skills
            const skills = resume.extracted?.skills || [];
            document.getElementById('skillsMatch').innerHTML = skills.length > 0
                ? skills.map(skill => `
                    <div class="skill-match-item">
                        <div class="skill-match-icon matched">&#10003;</div>
                        <div class="skill-match-info">
                            <div class="skill-match-name">${DashboardUI.escapeHtml(skill.name)}</div>
                            <div class="skill-match-weight">${DashboardUI.escapeHtml(skill.category)}</div>
                        </div>
                    </div>
                `).join('')
                : '<p class="text-muted">No skills detected</p>';
        }

        // Update resume text
        document.getElementById('resumeText').textContent = resume.rawText || 'No text extracted';

        // Update decision UI based on current status
        updateDecisionUI(resume, currentRoleId);

        // Show detail view
        App.showView('resumeDetailView');

        // Scroll to top only when navigating between resumes (not when making decisions)
        if (scrollToTop) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    // Generate navigation buttons HTML
    function getNavigationButtonsHtml(resumeId) {
        const { previousId, nextId, currentIndex, total } = getNavigationResumeIds(resumeId);

        return `
            <div class="resume-navigation-section">
                <hr style="margin: var(--space-4) 0; border: none; border-top: 1px solid var(--gray-200);">
                <div class="resume-navigation">
                    <button class="btn btn-secondary btn-sm" id="prevResumeBtn" ${!previousId ? 'disabled' : ''}>
                        <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
                            <path fill-rule="evenodd" d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z" clip-rule="evenodd"/>
                        </svg>
                        Previous
                    </button>
                    <span class="navigation-info">Resume ${currentIndex} of ${total}</span>
                    <button class="btn btn-secondary btn-sm" id="nextResumeBtn" ${!nextId ? 'disabled' : ''}>
                        Next
                        <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
                            <path fill-rule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clip-rule="evenodd"/>
                        </svg>
                    </button>
                </div>
            </div>
        `;
    }

    // Attach navigation event listeners
    function attachNavigationListeners(resumeId, roleId) {
        const { previousId, nextId } = getNavigationResumeIds(resumeId);

        // Clean old listeners by cloning elements
        const prevBtn = cleanElement('prevResumeBtn');
        const nextBtn = cleanElement('nextResumeBtn');

        if (prevBtn) {
            prevBtn.addEventListener('click', () => {
                if (previousId) {
                    showDetail(previousId, roleId, true); // Scroll to top when navigating
                }
            });
        }

        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                if (nextId) {
                    showDetail(nextId, roleId, true); // Scroll to top when navigating
                }
            });
        }
    }

    // Update decision UI based on current status
    function updateDecisionUI(resume, roleId) {
        const decisionCard = document.querySelector('.decision-card .card-body');
        if (!decisionCard) return;

        const evaluation = roleId && resume.evaluations?.[roleId];
        const currentStatus = evaluation?.status;

        if (currentStatus && currentStatus !== 'pending') {
            // Already decided - show current status with change option
            const statusConfig = {
                'shortlisted': { label: 'Shortlisted', class: 'success', icon: '✓' },
                'rejected': { label: 'Rejected', class: 'danger', icon: '✗' }
            };
            const config = statusConfig[currentStatus];
            const decidedDate = evaluation.decidedAt ?
                new Date(evaluation.decidedAt).toLocaleString() : 'Unknown';

            decisionCard.innerHTML = `
                <div class="current-decision">
                    <div class="decision-status-banner decision-${currentStatus}">
                        <div class="status-icon">${config.icon}</div>
                        <div class="status-content">
                            <div class="status-label">Current Status</div>
                            <div class="status-value">${config.label}</div>
                            <div class="status-date">Decided on ${decidedDate}</div>
                        </div>
                    </div>
                    ${evaluation.notes ? `
                        <div class="decision-notes-display">
                            <strong>Notes:</strong>
                            <p>${DashboardUI.escapeHtml(evaluation.notes)}</p>
                        </div>
                    ` : ''}
                    <div class="decision-change-section">
                        <button class="btn btn-secondary" id="changeDecisionBtn">
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                                <path d="M3 8v1h1l5-5-1-1-5 5zM9.5 3.5l-1-1 1-1a.5.5 0 01.7 0l.3.3a.5.5 0 010 .7l-1 1z"/>
                            </svg>
                            Change Decision
                        </button>
                        <div class="change-decision-options hidden" id="changeDecisionOptions">
                            <div class="form-group">
                                <label for="newDecisionSelect">New Decision:</label>
                                <select id="newDecisionSelect" class="select">
                                    <option value="pending">Pending</option>
                                    <option value="shortlisted" ${currentStatus === 'shortlisted' ? 'selected' : ''}>Shortlist</option>
                                    <option value="rejected" ${currentStatus === 'rejected' ? 'selected' : ''}>Reject</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label for="changeDecisionNotes">Notes (optional):</label>
                                <textarea id="changeDecisionNotes" class="input" rows="2" placeholder="Reason for changing decision...">${evaluation.notes || ''}</textarea>
                            </div>
                            <div class="decision-buttons">
                                <button class="btn btn-secondary btn-sm" id="cancelChangeBtn">Cancel</button>
                                <button class="btn btn-primary btn-sm" id="confirmChangeBtn">Confirm Change</button>
                            </div>
                        </div>
                    </div>
                    ${getNavigationButtonsHtml(resume.id)}
                </div>
            `;

            // Add event listeners for change decision
            document.getElementById('changeDecisionBtn')?.addEventListener('click', () => {
                document.getElementById('changeDecisionOptions').classList.remove('hidden');
                document.getElementById('changeDecisionBtn').classList.add('hidden');
            });

            document.getElementById('cancelChangeBtn')?.addEventListener('click', () => {
                document.getElementById('changeDecisionOptions').classList.add('hidden');
                document.getElementById('changeDecisionBtn').classList.remove('hidden');
            });

            document.getElementById('confirmChangeBtn')?.addEventListener('click', async () => {
                const newStatus = document.getElementById('newDecisionSelect').value;
                const notes = document.getElementById('changeDecisionNotes').value;

                if (newStatus === currentStatus && notes === (evaluation.notes || '')) {
                    App.showToast('No changes made', 'info');
                    return;
                }

                if (confirm(`Are you sure you want to change this decision to "${newStatus}"?`)) {
                    await ResumeManager.updateStatus(resume.id, roleId, newStatus, notes);

                    // Record as new decision if changing to shortlisted/rejected
                    if (newStatus !== 'pending' && newStatus !== currentStatus) {
                        await Learner.recordDecision(resume, roleId, newStatus, evaluation.score);
                    }

                    App.showToast('Decision updated successfully', 'success');

                    // Refresh view
                    showDetail(resume.id, roleId);

                    // Update lists
                    if (window.ResumeListUI) {
                        ResumeListUI.refresh();
                    }
                    DashboardUI.updateStats();
                }
            });
        } else {
            // Not decided yet - show standard decision buttons
            decisionCard.innerHTML = `
                <div class="decision-actions">
                    <div class="form-group">
                        <label for="decisionNotes">Notes (optional)</label>
                        <textarea id="decisionNotes" class="input" rows="2" placeholder="Add notes about this candidate..."></textarea>
                    </div>
                    <div class="decision-buttons">
                        <button class="btn btn-success btn-lg" id="shortlistBtn">
                            <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
                                <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/>
                            </svg>
                            Shortlist
                        </button>
                        <button class="btn btn-danger btn-lg" id="rejectBtn">
                            <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
                                <path fill-rule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clip-rule="evenodd"/>
                            </svg>
                            Reject
                        </button>
                    </div>
                    ${getNavigationButtonsHtml(resume.id)}
                </div>
            `;

            // Re-attach event listeners for shortlist/reject buttons
            document.getElementById('shortlistBtn')?.addEventListener('click', () => {
                if (currentResumeId && currentRoleId) {
                    const notes = document.getElementById('decisionNotes').value;
                    handleDecision(currentResumeId, 'shortlisted', notes);
                } else {
                    App.showToast('Please select a role first', 'warning');
                }
            });

            document.getElementById('rejectBtn')?.addEventListener('click', () => {
                if (currentResumeId && currentRoleId) {
                    const notes = document.getElementById('decisionNotes').value;
                    handleDecision(currentResumeId, 'rejected', notes);
                } else {
                    App.showToast('Please select a role first', 'warning');
                }
            });
        }

        // Attach navigation event listeners
        attachNavigationListeners(resume.id, roleId);
    }

    // Format education level
    function formatEducation(level) {
        const labels = {
            none: 'Not specified',
            high_school: 'High School',
            associate: "Associate's Degree",
            bachelor: "Bachelor's Degree",
            master: "Master's Degree",
            phd: 'PhD / Doctorate'
        };
        return labels[level] || level || 'Not specified';
    }

    // Build AI insights section
    function buildAIInsightsSection(aiAnalysis) {
        const section = document.createElement('div');
        section.id = 'aiInsightsSection';
        section.className = 'card ai-insights-card';

        const strengthsList = aiAnalysis.strengths && aiAnalysis.strengths.length > 0
            ? aiAnalysis.strengths.map(s => `<li>${DashboardUI.escapeHtml(s)}</li>`).join('')
            : '<li class="text-muted">No strengths identified</li>';

        const weaknessesList = aiAnalysis.weaknesses && aiAnalysis.weaknesses.length > 0
            ? aiAnalysis.weaknesses.map(w => `<li>${DashboardUI.escapeHtml(w)}</li>`).join('')
            : '<li class="text-muted">No concerns identified</li>';

        const experienceQuality = aiAnalysis.experienceQuality || {};
        const culturalFit = aiAnalysis.culturalFit || {};
        const recommendation = aiAnalysis.recommendation || {};

        section.innerHTML = `
            <div class="card-header">
                <h2>
                    🤖 AI-Powered Analysis
                    <span class="badge badge-primary">Claude AI</span>
                </h2>
            </div>
            <div class="card-body">
                ${aiAnalysis.summary ? `
                    <div class="ai-summary">
                        <h4>Summary</h4>
                        <p>${DashboardUI.escapeHtml(aiAnalysis.summary)}</p>
                    </div>
                ` : ''}

                <div class="ai-insights-grid">
                    <div class="ai-insight-box">
                        <h4>✓ Key Strengths</h4>
                        <ul class="insight-list strengths-list">${strengthsList}</ul>
                    </div>

                    <div class="ai-insight-box">
                        <h4>⚠ Potential Concerns</h4>
                        <ul class="insight-list weaknesses-list">${weaknessesList}</ul>
                    </div>
                </div>

                ${experienceQuality.score !== undefined ? `
                    <div class="ai-score-section">
                        <h4>Experience Quality Assessment</h4>
                        <div class="score-with-bar">
                            <div class="score-bar">
                                <div class="score-bar-fill ${Scorer.getScoreCategory(experienceQuality.score)}"
                                     style="width: ${experienceQuality.score}%"></div>
                            </div>
                            <span class="score-value">${Math.round(experienceQuality.score)}/100</span>
                        </div>
                        ${experienceQuality.reasoning ? `
                            <p class="score-reasoning">${DashboardUI.escapeHtml(experienceQuality.reasoning)}</p>
                        ` : ''}
                    </div>
                ` : ''}

                ${culturalFit.score !== undefined ? `
                    <div class="ai-score-section">
                        <h4>Cultural Fit Assessment</h4>
                        <div class="score-with-bar">
                            <div class="score-bar">
                                <div class="score-bar-fill ${Scorer.getScoreCategory(culturalFit.score)}"
                                     style="width: ${culturalFit.score}%"></div>
                            </div>
                            <span class="score-value">${Math.round(culturalFit.score)}/100</span>
                        </div>
                        ${culturalFit.reasoning ? `
                            <p class="score-reasoning">${DashboardUI.escapeHtml(culturalFit.reasoning)}</p>
                        ` : ''}
                    </div>
                ` : ''}

                ${recommendation.action ? `
                    <div class="ai-recommendation">
                        <h4>AI Recommendation</h4>
                        <div class="recommendation-badge ${recommendation.action}">
                            ${recommendation.action === 'strong_recommend' || recommendation.action === 'recommend' ? '✓ Recommended' : recommendation.action === 'reject' ? '✗ Not Recommended' : recommendation.action === 'consider' ? '🤔 Consider' : recommendation.action === 'screen_call' ? '📞 Screen Call' : '? Review Required'}
                        </div>
                        ${recommendation.confidence ? `
                            <div class="confidence-meter">
                                <span class="confidence-label">Confidence:</span>
                                <div class="confidence-bar">
                                    <div class="confidence-fill" style="width: ${recommendation.confidence}%"></div>
                                </div>
                                <span class="confidence-value">${Math.round(recommendation.confidence)}%</span>
                            </div>
                        ` : ''}
                        ${recommendation.reasoning ? `
                            <p class="recommendation-reasoning">${DashboardUI.escapeHtml(recommendation.reasoning)}</p>
                        ` : ''}
                    </div>
                ` : ''}

                ${aiAnalysis.semanticSkills && aiAnalysis.semanticSkills.length > 0 ? `
                    <div class="semantic-skills-section">
                        <h4>AI-Detected Skills</h4>
                        <div class="semantic-skills-grid">
                            ${aiAnalysis.semanticSkills.map(skill => `
                                <div class="semantic-skill-badge">
                                    <span class="skill-name">${DashboardUI.escapeHtml(skill.name)}</span>
                                    ${skill.proficiency ? `
                                        <span class="skill-proficiency ${skill.proficiency.toLowerCase()}">${skill.proficiency}</span>
                                    ` : ''}
                                </div>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}
            </div>
        `;

        return section;
    }

    // Handle file upload
    async function handleFileUpload(files) {
        // Enhanced file validation with detailed error reporting
        const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
        const ALLOWED_EXTENSIONS = ['.pdf', '.doc', '.docx', '.txt'];
        const ALLOWED_MIME_TYPES = [
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'text/plain'
        ];

        const validFiles = [];
        const errors = [];

        Array.from(files).forEach(file => {
            // Check 1: Empty file
            if (file.size === 0) {
                errors.push(`${file.name}: File is empty (0 bytes)`);
                return;
            }

            // Check 2: File size
            if (file.size > MAX_FILE_SIZE) {
                const sizeMB = (file.size / (1024 * 1024)).toFixed(2);
                errors.push(`${file.name}: File too large (${sizeMB}MB). Maximum size is 10MB.`);
                return;
            }

            // Check 3: File type
            const ext = file.name.toLowerCase();
            const hasValidExtension = ALLOWED_EXTENSIONS.some(validExt => ext.endsWith(validExt));
            const hasValidMimeType = ALLOWED_MIME_TYPES.includes(file.type);

            if (!hasValidExtension && !hasValidMimeType) {
                errors.push(`${file.name}: Invalid file type. Please upload PDF, DOC, DOCX, or TXT files only.`);
                return;
            }

            // File passed all validations
            validFiles.push(file);
        });

        // Show validation errors
        if (errors.length > 0) {
            errors.forEach(error => {
                App.showToast(error, 'error');
            });

            // If no valid files, return early
            if (validFiles.length === 0) {
                return;
            }
        }

        // Show loading overlay for multiple files
        if (validFiles.length > 1) {
            App.showLoading(`Processing ${validFiles.length} resumes...`);
        } else {
            App.showToast(`Processing ${validFiles.length} file(s)...`, 'info');
        }

        let successCount = 0;
        let aiAnalysisCount = 0;

        for (let i = 0; i < validFiles.length; i++) {
            const file = validFiles[i];

            // Update loading message
            if (validFiles.length > 1) {
                App.showLoading(`Processing resume ${i + 1} of ${validFiles.length}...`);
            }

            try {
                // Parse file based on type
                let text = '';
                const fileExt = file.name.toLowerCase();

                if (fileExt.endsWith('.txt')) {
                    // Handle TXT files
                    try {
                        text = await file.text();
                    } catch (txtError) {
                        App.showToast(`${file.name}: Failed to read text file. Error: ${txtError.message}`, 'error');
                        continue;
                    }
                } else if (fileExt.endsWith('.doc') || fileExt.endsWith('.docx')) {
                    // Handle Word documents
                    if (fileExt.endsWith('.docx') && window.mammoth) {
                        // Use mammoth.js for DOCX files
                        try {
                            const arrayBuffer = await file.arrayBuffer();
                            const result = await mammoth.extractRawText({ arrayBuffer });
                            text = result.value;
                        } catch (docError) {
                            App.showToast(`${file.name}: Failed to parse DOCX file. The file may be corrupted or password-protected. Try converting to PDF.`, 'error');
                            continue;
                        }
                    } else {
                        // Fallback for .doc files or if mammoth not available
                        try {
                            const arrayBuffer = await file.arrayBuffer();
                            const uint8Array = new Uint8Array(arrayBuffer);

                            // Basic text extraction
                            text = new TextDecoder('utf-8', { fatal: false }).decode(uint8Array);

                            // Clean up binary junk
                            text = text.replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F-\x9F]/g, ' ')
                                .replace(/\s+/g, ' ')
                                .trim();

                            if (text.length < 100) {
                                throw new Error('Could not extract sufficient text');
                            }
                        } catch (docError) {
                            App.showToast(`${file.name}: Legacy .doc format not supported. Please save as .docx or convert to PDF for best results.`, 'error');
                            continue;
                        }
                    }
                } else {
                    // Handle PDF files
                    try {
                        const result = await ResumeParser.parsePDF(file);
                        text = result.text;

                        if (!result.text && result.error) {
                            throw new Error(result.error);
                        }
                    } catch (pdfError) {
                        App.showToast(`${file.name}: Failed to parse PDF. The file may be corrupted, password-protected, or contain only images. Error: ${pdfError.message}`, 'error');
                        continue;
                    }
                }

                // Validate we got some text
                if (!text || text.trim().length < 50) {
                    App.showToast(`${file.name}: File appears to be empty or contains insufficient text (less than 50 characters). Please check the file.`, 'warning');
                    continue;
                }

                // Extract structured data
                const structured = ResumeParser.extractStructuredData(text);

                // Create resume record with proper fallback for name
                const candidateName = structured.candidate?.name;
                const displayName = candidateName && candidateName.length > 2 && !candidateName.match(/^\d+\s*\/\s*\d+$/)
                    ? candidateName
                    : file.name.replace(/\.(pdf|doc|docx|txt)$/i, '');

                const resume = ResumeManager.add({
                    fileName: file.name,
                    rawText: text,
                    normalizedText: ResumeParser.normalizeText(text),
                    candidate: {
                        ...structured.candidate,
                        name: displayName
                    },
                    sections: structured.sections,
                    extracted: structured.extracted
                });

                successCount++;

                // NEW: Automatically trigger AI analysis if Claude is available
                if (window.ClaudeService && window.ClaudeService.isInitialized()) {
                    try {
                        App.showToast(`🤖 Analyzing ${file.name} with AI...`, 'info');

                        // Get job description if role is selected
                        let roleId = currentRoleId || document.getElementById('screeningRoleSelect')?.value;

                        await ResumeParser.enhanceWithAI(resume, roleId);
                        aiAnalysisCount++;
                    } catch (aiError) {
                        // Continue without AI analysis - statistical scoring will still work
                    }
                }

                // NEW: Generate embedding if Vector Store is configured
                if (window.VectorStore && window.VectorStore.isConfigured()) {
                    try {
                        await window.VectorStore.embedResume(resume);
                    } catch (embedError) {
                        // Silently continue
                    }
                }

            } catch (error) {
                App.showToast(`Failed to process ${file.name}`, 'error');
            }
        }

        // Hide loading overlay
        if (validFiles.length > 1) {
            App.hideLoading();
        }

        // Show summary
        let message = `${successCount} resume(s) uploaded successfully`;
        if (aiAnalysisCount > 0) {
            message += ` (${aiAnalysisCount} analyzed with AI 🤖)`;
        }
        App.showToast(message, 'success');

        await loadResumeQueue();
        DashboardUI.updateStats();
    }

    // Initialize
    function init() {
        // Prevent multiple initializations
        if (initialized) {
            return;
        }

        // Back button for resume detail view
        document.getElementById('detailBackBtn').addEventListener('click', () => {
            // Return to role detail view if we have a role context, otherwise dashboard
            if (currentRoleId) {
                App.showRoleDetail(currentRoleId);
            } else {
                App.showDashboard();
            }
        });

        // NOTE: Upload functionality moved to role detail view
        // The old resume screening view with upload area has been removed

        // Decision buttons in detail view
        document.getElementById('shortlistBtn').addEventListener('click', () => {
            if (currentResumeId && currentRoleId) {
                const notes = document.getElementById('decisionNotes').value;
                handleDecision(currentResumeId, 'shortlisted', notes);
                // Return to role detail view
                App.showRoleDetail(currentRoleId);
            } else {
                App.showToast('Please select a role first', 'warning');
            }
        });

        document.getElementById('rejectBtn').addEventListener('click', () => {
            if (currentResumeId && currentRoleId) {
                const notes = document.getElementById('decisionNotes').value;
                handleDecision(currentResumeId, 'rejected', notes);
                // Return to role detail view
                App.showRoleDetail(currentRoleId);
            } else {
                App.showToast('Please select a role first', 'warning');
            }
        });

        // Re-analyze button
        document.getElementById('reanalyzeBtn').addEventListener('click', async () => {
            if (!currentResumeId) {
                App.showToast('No resume loaded', 'warning');
                return;
            }

            if (!window.ClaudeService || !window.ClaudeService.isInitialized()) {
                App.showToast('Claude AI service not available', 'error');
                return;
            }

            const resume = ResumeManager.get(currentResumeId);
            if (!resume) {
                App.showToast('Resume not found', 'error');
                return;
            }

            // Confirm action
            if (!confirm(`Re-analyze "${resume.fileName || resume.candidate?.name}" with AI?\n\nThis will:\n- Re-run AI analysis with current model\n- Update AI-generated scores\n- Recalculate final scores for all roles`)) {
                return;
            }

            try {
                // Show non-blocking toast
                App.showToast('🤖 Re-analyzing with AI...', 'info');

                // Start re-analysis in background (non-blocking)
                ResumeManager.reanalyzeWithAI(currentResumeId).catch(error => {
                    App.showToast('Re-analysis failed: ' + error.message, 'error');
                });

                // Immediately refresh UI to show processing status
                if (currentRoleId) {
                    showDetail(currentResumeId, currentRoleId);
                }

                // EventBus listeners will automatically update UI when complete
            } catch (error) {
                App.showToast('Re-analysis failed: ' + error.message, 'error');
            }
        });

        // Delete button in detail view
        document.getElementById('deleteResumeDetailBtn').addEventListener('click', async () => {
            if (!currentResumeId) {
                App.showToast('No resume loaded', 'warning');
                return;
            }

            const resume = ResumeManager.get(currentResumeId);
            if (!resume) {
                App.showToast('Resume not found', 'error');
                return;
            }

            const candidateName = resume.candidate?.name || resume.fileName || 'this resume';

            if (!confirm(`Are you sure you want to delete "${candidateName}"?\n\nThis action cannot be undone.`)) {
                return;
            }

            try {
                await ResumeManager.remove(currentResumeId);
                App.showToast('Resume deleted successfully', 'success');

                // Return to role detail view or dashboard
                if (currentRoleId) {
                    App.showRoleDetail(currentRoleId);
                } else {
                    App.showDashboard();
                }
            } catch (error) {
                App.showToast('Failed to delete resume', 'error');
            }
        });

        initialized = true;
    }

    // Public API
    return {
        init,
        showScreening,
        showDetail,
        loadResumeQueue,
        handleFileUpload,
        setCurrentRole: (roleId) => { currentRoleId = roleId; }
    };
})();

// Make ResumeViewUI available globally
window.ResumeViewUI = ResumeViewUI;
