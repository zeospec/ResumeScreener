/* ==========================================================================
   Resume Screener - Role Editor UI Module
   Role configuration interface
   ========================================================================== */

const RoleEditorUI = (function() {
    'use strict';

    let currentRoleId = null;
    let editingSkillId = null;
    let initialized = false;

    // Show role editor
    function show(roleId = null) {
        currentRoleId = roleId;

        if (roleId) {
            loadRole(roleId);
            document.getElementById('roleEditorTitle').textContent = 'Edit Role';
            document.getElementById('deleteRoleBtn').classList.remove('hidden');
        } else {
            clearForm();
            document.getElementById('roleEditorTitle').textContent = 'New Role';
            document.getElementById('deleteRoleBtn').classList.add('hidden');
        }

        // Populate skill suggestions
        populateSkillSuggestions();
    }

    // Load role data into form
    function loadRole(roleId) {
        // Force cache invalidation to ensure we load the latest role data
        Storage.invalidateCache('roles');
        const role = RoleManager.get(roleId);
        if (!role) return;

        document.getElementById('roleName').value = role.name || '';
        document.getElementById('roleDescription').value = role.description || '';
        document.getElementById('minExp').value = role.criteria.experience?.minYears || 0;
        document.getElementById('maxExp').value = role.criteria.experience?.maxYears || 10;
        document.getElementById('expWeight').value = role.criteria.experience?.weight || 20;
        document.getElementById('eduLevel').value = role.criteria.education?.requiredLevel || 'none';
        document.getElementById('eduFields').value = role.criteria.education?.preferredFields?.join(', ') || '';
        document.getElementById('eduWeight').value = role.criteria.education?.weight || 15;

        // Keywords should be objects with {term, weight}, but handle legacy string format
        const keywords = (role.criteria.keywords || []).map(k => {
            // If it's already a string (legacy format), use it directly
            if (typeof k === 'string') return k;
            // If it's an object, extract the term
            return k.term;
        });
        document.getElementById('roleKeywords').value = keywords.join(', ');
        document.getElementById('keywordsWeight').value = role.weights?.keywords || 15;
        document.getElementById('shortlistThreshold').value = role.scoring?.shortlistThreshold || 70;
        document.getElementById('rejectThreshold').value = role.scoring?.autoRejectThreshold || 30;
        document.getElementById('statisticalWeight').value = role.scoring?.statisticalWeight ?? 50;
        document.getElementById('aiWeight').value = role.scoring?.aiWeight ?? 50;

        renderSkillsList(role.criteria.skills || []);
        updateLearningStatus(roleId);
    }

    // Clear form for new role
    function clearForm() {
        document.getElementById('roleName').value = '';
        document.getElementById('roleDescription').value = '';
        document.getElementById('minExp').value = 0;
        document.getElementById('maxExp').value = 10;
        document.getElementById('expWeight').value = 20;
        document.getElementById('eduLevel').value = 'none';
        document.getElementById('eduFields').value = '';
        document.getElementById('eduWeight').value = 15;
        document.getElementById('roleKeywords').value = '';
        document.getElementById('keywordsWeight').value = 15;
        document.getElementById('shortlistThreshold').value = 70;
        document.getElementById('rejectThreshold').value = 30;
        document.getElementById('statisticalWeight').value = 50;
        document.getElementById('aiWeight').value = 50;

        renderSkillsList([]);
        updateLearningStatus(null);
    }

    // Render skills list
    function renderSkillsList(skills) {
        const container = document.getElementById('skillsList');

        if (skills.length === 0) {
            container.innerHTML = '<div class="empty-state-small">No skills added yet. Click "Add Skill" to begin.</div>';
            return;
        }

        container.innerHTML = skills.map(skill => `
            <div class="skill-row" data-skill-id="${skill.id}">
                <div class="skill-row-name">${DashboardUI.escapeHtml(skill.name)}</div>
                <div class="skill-row-weight-control">
                    <input type="range"
                           class="skill-weight-slider"
                           min="0"
                           max="100"
                           step="5"
                           value="${skill.weight}"
                           data-skill-id="${skill.id}"
                           aria-label="Weight for ${DashboardUI.escapeHtml(skill.name)}">
                </div>
                <div class="skill-weight-value">${skill.weight}%</div>
                <span class="${skill.required ? 'skill-row-required' : 'skill-row-optional'}">
                    ${skill.required ? 'Required' : 'Optional'}
                </span>
                <div class="skill-row-actions">
                    <button class="btn btn-ghost btn-sm edit-skill-btn" title="Edit" aria-label="Edit ${DashboardUI.escapeHtml(skill.name)}">
                        <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
                            <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z"/>
                        </svg>
                    </button>
                    <button class="btn btn-ghost btn-sm delete-skill-btn" title="Delete" aria-label="Delete ${DashboardUI.escapeHtml(skill.name)}">
                        <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor">
                            <path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clip-rule="evenodd"/>
                        </svg>
                    </button>
                </div>
            </div>
        `).join('');

        // Add event listeners for sliders
        container.querySelectorAll('.skill-weight-slider').forEach(slider => {
            slider.addEventListener('input', async (e) => {
                const skillId = e.target.dataset.skillId;
                const newWeight = parseInt(e.target.value);
                const row = e.target.closest('.skill-row');
                const weightDisplay = row.querySelector('.skill-weight-value');
                weightDisplay.textContent = `${newWeight}%`;

                // Use updateSkill method instead of direct mutation
                await RoleManager.updateSkill(currentRoleId, skillId, { weight: newWeight });
                // Force re-render to ensure consistency
                const updatedRole = RoleManager.get(currentRoleId);
                renderSkillsList(updatedRole.criteria.skills);
            });
        });

        // Add event listeners for edit buttons
        container.querySelectorAll('.edit-skill-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const skillId = e.target.closest('.skill-row').dataset.skillId;
                showSkillModal(skillId);
            });
        });

        // Add event listeners for delete buttons
        container.querySelectorAll('.delete-skill-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const skillId = e.target.closest('.skill-row').dataset.skillId;
                deleteSkill(skillId);
            });
        });
    }

    // Update learning status display
    function updateLearningStatus(roleId) {
        if (!roleId) {
            document.getElementById('decisionCount').textContent = '0';
            document.getElementById('modelVersion').textContent = '0';
            return;
        }

        const stats = Learner.getTrainingStats(roleId);
        document.getElementById('decisionCount').textContent = stats.totalDecisions;
        document.getElementById('modelVersion').textContent = stats.modelVersion;
    }

    // Populate skill suggestions datalist
    function populateSkillSuggestions() {
        const datalist = document.getElementById('skillSuggestions');
        datalist.innerHTML = Config.SKILL_LIBRARY.map(skill =>
            `<option value="${DashboardUI.escapeHtml(skill.name)}">`
        ).join('');
    }

    // Show skill modal
    function showSkillModal(skillId = null) {
        editingSkillId = skillId;

        const modal = document.getElementById('skillModal');
        const title = document.getElementById('skillModalTitle');

        if (skillId) {
            title.textContent = 'Edit Skill';
            // Force cache invalidation to ensure we load the latest skill data
            Storage.invalidateCache('roles');
            const role = RoleManager.get(currentRoleId);
            const skill = role?.criteria.skills.find(s => s.id === skillId);

            if (skill) {
                document.getElementById('skillName').value = skill.name;
                document.getElementById('skillWeight').value = skill.weight;
                document.getElementById('skillWeightValue').textContent = skill.weight;
                document.getElementById('skillRequired').checked = skill.required;

                // Handle aliases - could be string or array
                let aliasesValue = '';
                if (skill.aliases) {
                    if (Array.isArray(skill.aliases)) {
                        aliasesValue = skill.aliases.join(', ');
                    } else if (typeof skill.aliases === 'string') {
                        aliasesValue = skill.aliases;
                    }
                }
                document.getElementById('skillAliases').value = aliasesValue;
            }
        } else {
            title.textContent = 'Add Skill';
            document.getElementById('skillName').value = '';
            document.getElementById('skillWeight').value = 50;
            document.getElementById('skillWeightValue').textContent = '50';
            document.getElementById('skillRequired').checked = false;
            document.getElementById('skillAliases').value = '';
        }

        modal.classList.remove('hidden');
    }

    // Hide skill modal
    function hideSkillModal() {
        document.getElementById('skillModal').classList.add('hidden');
        editingSkillId = null;
    }

    // Save skill from modal
    async function saveSkill() {
        const name = document.getElementById('skillName').value.trim();
        if (!name) {
            App.showToast('Please enter a skill name', 'error');
            return;
        }

        const skillData = {
            name,
            weight: parseInt(document.getElementById('skillWeight').value, 10),
            required: document.getElementById('skillRequired').checked,
            aliases: document.getElementById('skillAliases').value
                .split(',')
                .map(a => a.trim())
                .filter(a => a)
        };

        // Get existing skill info from library (only for category)
        const librarySkill = Config.getSkillByName(name);
        if (librarySkill) {
            skillData.category = librarySkill.category;
            // NOTE: Don't merge library aliases - the skill matcher already checks
            // library aliases separately via Config.getSkillByName()
            // Only store user's custom aliases here
        }

        if (currentRoleId) {
            if (editingSkillId) {
                await RoleManager.updateSkill(currentRoleId, editingSkillId, skillData);
            } else {
                await RoleManager.addSkill(currentRoleId, skillData);
            }

            Storage.invalidateCache('roles');  // Force fresh read
            const role = RoleManager.get(currentRoleId);
            renderSkillsList(role.criteria.skills);
        } else {
            // For new role, store temporarily
            App.showToast('Please save the role first before adding skills', 'warning');
        }

        hideSkillModal();
    }

    // Delete skill
    function deleteSkill(skillId) {
        if (!currentRoleId) return;

        RoleManager.removeSkill(currentRoleId, skillId);
        const role = RoleManager.get(currentRoleId);
        renderSkillsList(role.criteria.skills);
    }

    // Save role
    async function saveRole() {
        const name = document.getElementById('roleName').value.trim();
        if (!name) {
            App.showToast('Please enter a role name', 'error');
            return;
        }

        const eduLevel = document.getElementById('eduLevel').value;
        const eduFieldsInput = document.getElementById('eduFields').value.trim();
        const eduFields = eduFieldsInput ? eduFieldsInput.split(',').map(f => f.trim()).filter(f => f) : [];

        const keywordsInput = document.getElementById('roleKeywords').value.trim();
        // Convert keywords to objects with {term, weight} structure
        const keywords = keywordsInput
            ? keywordsInput.split(',').map(k => ({
                term: k.trim(),
                weight: 50 // Default weight for keywords
              })).filter(k => k.term)
            : [];

        const roleData = {
            name,
            description: document.getElementById('roleDescription').value.trim(),
            criteria: {
                experience: {
                    minYears: parseInt(document.getElementById('minExp').value, 10) || 0,
                    maxYears: parseInt(document.getElementById('maxExp').value, 10) || 20,
                    weight: parseInt(document.getElementById('expWeight').value, 10) || 20
                },
                education: {
                    requiredLevel: eduLevel,
                    preferredFields: eduFields,
                    weight: parseInt(document.getElementById('eduWeight').value, 10) || 15
                },
                keywords: keywords
            },
            weights: {
                keywords: parseInt(document.getElementById('keywordsWeight').value, 10) || 15
            },
            scoring: {
                shortlistThreshold: parseInt(document.getElementById('shortlistThreshold').value, 10) || 70,
                autoRejectThreshold: parseInt(document.getElementById('rejectThreshold').value, 10) || 30,
                statisticalWeight: parseInt(document.getElementById('statisticalWeight').value, 10) ?? 50,
                aiWeight: parseInt(document.getElementById('aiWeight').value, 10) ?? 50
            }
        };

        let savedRoleId;
        if (currentRoleId) {
            await RoleManager.update(currentRoleId, roleData);
            App.showToast('Role updated successfully', 'success');
            savedRoleId = currentRoleId;
        } else {
            const newRole = await RoleManager.create(roleData);
            App.showToast('Role created successfully', 'success');
            savedRoleId = newRole.id;
        }

        DashboardUI.updateStats();

        // Navigate to role detail view for better UX
        RoleDetailUI.show(savedRoleId);
    }

    // Delete role
    async function deleteRole() {
        if (!currentRoleId) return;

        // Get count of resumes associated with this role
        const associatedResumes = ResumeManager.getByRole(currentRoleId);
        const resumeCount = associatedResumes.length;

        // Build confirmation message
        let message = 'Are you sure you want to delete this role?\n\n';
        message += 'This will also delete:\n';
        message += `• ${resumeCount} resume${resumeCount !== 1 ? 's' : ''} associated with this role\n`;
        message += '• All learning data and patterns\n\n';
        message += 'This action cannot be undone.';

        if (confirm(message)) {
            App.showLoading('Deleting role and associated resumes...');
            try {
                await RoleManager.remove(currentRoleId);
                App.hideLoading();
                App.showToast(`Role and ${resumeCount} resume${resumeCount !== 1 ? 's' : ''} deleted`, 'success');
                App.showDashboard();
            } catch (error) {
                App.hideLoading();
                App.showToast('Failed to delete role', 'error');
            }
        }
    }

    // Show patterns modal
    function showPatternsModal() {
        if (!currentRoleId) return;

        const patterns = Learner.getPatterns(currentRoleId);
        const stats = Learner.getTrainingStats(currentRoleId);
        const insights = Learner.getInsights(currentRoleId);

        const content = document.getElementById('patternsContent');

        if (stats.totalDecisions < 3) {
            content.innerHTML = `
                <div class="empty-state">
                    <p>Not enough data for patterns</p>
                    <span>Make at least 3 shortlist/reject decisions to start learning patterns.</span>
                </div>
            `;
            document.getElementById('patternsModal').classList.remove('hidden');
            return;
        }

        let html = '';

        // AI Insights section (Natural language explanations from Claude)
        if (patterns.aiInsights && Object.keys(patterns.aiInsights).length > 0) {
            const insights = patterns.aiInsights;
            html += `
                <div class="patterns-section" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 16px; border-radius: 8px; margin-bottom: 16px;">
                    <h4 style="color: white; display: flex; align-items: center; gap: 8px; margin-bottom: 12px;">
                        <span style="font-size: 1.3em;">🧠</span> AI Insights
                        <span style="font-size: 0.75em; opacity: 0.8; font-weight: normal;">Generated every 10 decisions</span>
                    </h4>

                    ${insights.topSuccessFactors && insights.topSuccessFactors.length > 0 ? `
                        <div style="background: rgba(255, 255, 255, 0.15); padding: 12px; border-radius: 6px; margin-bottom: 10px;">
                            <strong style="display: block; margin-bottom: 8px;">✅ Top Success Factors:</strong>
                            <ul style="margin: 0; padding-left: 20px; line-height: 1.6;">
                                ${insights.topSuccessFactors.map(factor => `<li>${DashboardUI.escapeHtml(factor)}</li>`).join('')}
                            </ul>
                        </div>
                    ` : ''}

                    ${insights.commonRejectionReasons && insights.commonRejectionReasons.length > 0 ? `
                        <div style="background: rgba(255, 255, 255, 0.15); padding: 12px; border-radius: 6px; margin-bottom: 10px;">
                            <strong style="display: block; margin-bottom: 8px;">❌ Common Rejection Reasons:</strong>
                            <ul style="margin: 0; padding-left: 20px; line-height: 1.6;">
                                ${insights.commonRejectionReasons.map(reason => `<li>${DashboardUI.escapeHtml(reason)}</li>`).join('')}
                            </ul>
                        </div>
                    ` : ''}

                    ${insights.experienceTrends ? `
                        <div style="background: rgba(255, 255, 255, 0.15); padding: 12px; border-radius: 6px; margin-bottom: 10px;">
                            <strong style="display: block; margin-bottom: 8px;">📊 Experience Trends:</strong>
                            <div style="line-height: 1.6;">${DashboardUI.escapeHtml(insights.experienceTrends)}</div>
                        </div>
                    ` : ''}

                    ${insights.unexpectedPatterns && insights.unexpectedPatterns.length > 0 ? `
                        <div style="background: rgba(255, 255, 255, 0.15); padding: 12px; border-radius: 6px; margin-bottom: 10px;">
                            <strong style="display: block; margin-bottom: 8px;">🔍 Unexpected Patterns:</strong>
                            <ul style="margin: 0; padding-left: 20px; line-height: 1.6;">
                                ${insights.unexpectedPatterns.map(pattern => `<li>${DashboardUI.escapeHtml(pattern)}</li>`).join('')}
                            </ul>
                        </div>
                    ` : ''}

                    ${insights.recommendations && insights.recommendations.length > 0 ? `
                        <div style="background: rgba(255, 255, 255, 0.1); padding: 12px; border-radius: 6px; border-left: 4px solid rgba(255, 255, 255, 0.5);">
                            <strong style="display: block; margin-bottom: 8px;">💡 Recommendations:</strong>
                            <ul style="margin: 0; padding-left: 20px; line-height: 1.6;">
                                ${insights.recommendations.map(rec => `<li>${DashboardUI.escapeHtml(rec)}</li>`).join('')}
                            </ul>
                        </div>
                    ` : ''}
                </div>
            `;
        }

        // Insights section
        if (insights.length > 0) {
            html += `
                <div class="patterns-section">
                    <h4>Quick Insights</h4>
                    ${insights.map(insight => `
                        <div class="activity-item" style="margin-bottom: 8px;">
                            <div class="activity-icon ${insight.type === 'success' ? 'success' : insight.type === 'warning' ? 'danger' : 'primary'}">
                                ${insight.type === 'success' ? '&#10003;' : insight.type === 'warning' ? '!' : 'i'}
                            </div>
                            <div class="activity-content">
                                <div class="activity-text">${insight.message}</div>
                            </div>
                        </div>
                    `).join('')}
                </div>
            `;
        }

        // Skill importance with temporal trends
        const skillEntries = Object.entries(patterns.skillImportance || {})
            .filter(([_, data]) => data.sampleSize >= 2)
            .sort((a, b) => Math.abs(b[1].importance) - Math.abs(a[1].importance));

        // Build trend lookup map
        const trends = patterns.temporalTrends || {};
        const trendMap = new Map();
        if (trends.hasEnoughData && trends.trends) {
            trends.trends.forEach(trend => {
                trendMap.set(trend.skill, trend);
            });
        }

        if (skillEntries.length > 0) {
            html += `
                <div class="patterns-section">
                    <h4>Skill Importance${trends.hasEnoughData ? ' & Trends' : ''}</h4>
                    ${trends.hasEnoughData ? `
                        <p style="font-size: 0.85em; color: var(--text-muted); margin-bottom: 12px;">
                            📊 Comparing last 30 days vs previous 60 days (${trends.recentWindow.count} vs ${trends.olderWindow.count} decisions)
                        </p>
                    ` : ''}
                    <table class="patterns-table">
                        <thead>
                            <tr>
                                <th>Skill</th>
                                <th>Accept Rate</th>
                                <th>Reject Rate</th>
                                <th>Importance</th>
                                ${trends.hasEnoughData ? '<th>Trend</th>' : ''}
                                <th>Confidence</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${skillEntries.slice(0, 10).map(([skill, data]) => {
                                const confidence = data.confidence || { level: 'low', color: '#dc2626', label: 'Low Confidence' };
                                const confidenceTooltip = confidence.level === 'high'
                                    ? `High confidence - based on ${data.sampleSize} decisions (≥15 samples)`
                                    : confidence.level === 'medium'
                                    ? `Medium confidence - based on ${data.sampleSize} decisions (5-14 samples)`
                                    : `Low confidence - based on ${data.sampleSize} decisions (<5 samples)`;

                                const trend = trendMap.get(skill);
                                let trendHtml = '';
                                if (trend && trends.hasEnoughData) {
                                    const arrow = trend.direction === 'increasing' ? '↑' : trend.direction === 'decreasing' ? '↓' : '→';
                                    const color = trend.direction === 'increasing' ? '#16a34a' : trend.direction === 'decreasing' ? '#dc2626' : '#6b7280';
                                    const trendTooltip = `${trend.direction === 'increasing' ? 'Increasing' : trend.direction === 'decreasing' ? 'Decreasing' : 'Stable'}: ${trend.percentChange > 0 ? '+' : ''}${trend.percentChange}% change from ${trend.olderImportance}% to ${trend.recentImportance}%`;

                                    trendHtml = `
                                        <td style="text-align: center;">
                                            <span style="color: ${color}; font-size: 1.2em; font-weight: 600;" title="${trendTooltip}">
                                                ${arrow} ${Math.abs(trend.percentChange)}%
                                            </span>
                                        </td>
                                    `;
                                } else if (trends.hasEnoughData) {
                                    trendHtml = '<td style="text-align: center; color: var(--text-muted);">—</td>';
                                }

                                return `
                                    <tr>
                                        <td>${DashboardUI.escapeHtml(skill)}</td>
                                        <td>${Math.round(data.acceptRate * 100)}%</td>
                                        <td>${Math.round(data.rejectRate * 100)}%</td>
                                        <td>
                                            <div class="importance-bar">
                                                <div class="importance-bar-fill ${data.importance >= 0 ? 'positive' : 'negative'}"
                                                     style="width: ${Math.abs(data.importance) * 100}%"></div>
                                            </div>
                                            ${data.importance > 0 ? '+' : ''}${Math.round(data.importance * 100)}%
                                        </td>
                                        ${trendHtml}
                                        <td>
                                            <span class="confidence-badge"
                                                  style="background-color: ${confidence.color}; color: white; padding: 4px 8px; border-radius: 4px; font-size: 0.85em; font-weight: 500; display: inline-block;"
                                                  title="${confidenceTooltip}">
                                                ${confidence.level.toUpperCase()} (n=${data.sampleSize})
                                            </span>
                                        </td>
                                    </tr>
                                `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            `;
        }

        // Red Flags - Skills associated with rejection
        const negativeSkills = Object.entries(patterns.skillImportance || {})
            .filter(([_, data]) => data.importance < -0.2 && data.sampleSize >= 3)
            .sort((a, b) => a[1].importance - b[1].importance)
            .slice(0, 5);

        if (negativeSkills.length > 0) {
            html += `
                <div class="patterns-section" style="border-left: 4px solid #dc2626; background: #fef2f2; padding: 16px; border-radius: 6px;">
                    <h4 style="color: #dc2626; display: flex; align-items: center; gap: 8px;">
                        <span>⚠️</span> Red Flags
                    </h4>
                    <p style="color: #991b1b; font-size: 0.9em; margin-bottom: 12px; line-height: 1.5;">
                        Skills and patterns frequently associated with rejected candidates:
                    </p>
                    <div style="display: flex; flex-direction: column; gap: 10px;">
                        ${negativeSkills.map(([skill, data]) => {
                            const confidence = data.confidence || { level: 'low', color: '#dc2626', label: 'Low Confidence' };
                            return `
                                <div style="background: white; padding: 12px; border-radius: 6px; border: 1px solid #fecaca;">
                                    <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 6px;">
                                        <strong style="color: #991b1b; font-size: 1em;">${DashboardUI.escapeHtml(skill)}</strong>
                                        <span class="confidence-badge"
                                              style="background-color: ${confidence.color}; color: white; padding: 2px 6px; border-radius: 3px; font-size: 0.75em; font-weight: 500;">
                                            ${confidence.level.toUpperCase()}
                                        </span>
                                    </div>
                                    <div style="font-size: 0.85em; color: #7f1d1d; line-height: 1.5;">
                                        <div style="margin-bottom: 4px;">
                                            📊 <strong>Rejection Rate:</strong> ${Math.round(data.rejectRate * 100)}%
                                            (rejected ${Math.round(data.rejectRate * data.sampleSize)} out of ${data.sampleSize} candidates)
                                        </div>
                                        <div style="margin-bottom: 4px;">
                                            ✅ <strong>Acceptance Rate:</strong> ${Math.round(data.acceptRate * 100)}%
                                        </div>
                                        <div>
                                            📉 <strong>Negative Impact:</strong> ${Math.round(data.importance * 100)}% importance score
                                        </div>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                    <div style="margin-top: 12px; padding: 10px; background: #fee2e2; border-radius: 4px; font-size: 0.85em; color: #7f1d1d;">
                        💡 <strong>Note:</strong> These patterns are learned from your past decisions. Consider reviewing if these skills should truly be rejection factors.
                    </div>
                </div>
            `;
        }

        // Optimal thresholds
        if (patterns.optimalThresholds?.score) {
            html += `
                <div class="patterns-section">
                    <h4>Learned Thresholds</h4>
                    <div class="info-list">
                        ${patterns.optimalThresholds.experience ? `
                            <div class="info-item">
                                <span class="info-label">Experience Range:</span>
                                <span class="info-value">${patterns.optimalThresholds.experience.min} - ${patterns.optimalThresholds.experience.max} years</span>
                            </div>
                        ` : ''}
                        ${patterns.optimalThresholds.score ? `
                            <div class="info-item">
                                <span class="info-label">Suggested Score Threshold:</span>
                                <span class="info-value">${patterns.optimalThresholds.score.suggestedThreshold}</span>
                            </div>
                        ` : ''}
                        ${patterns.optimalThresholds.skillMatchPercent ? `
                            <div class="info-item">
                                <span class="info-label">Skill Match Target:</span>
                                <span class="info-value">${patterns.optimalThresholds.skillMatchPercent}%</span>
                            </div>
                        ` : ''}
                    </div>
                </div>
            `;
        }

        // Feature Interactions - Multi-feature combinations
        const interactions = patterns.featureInteractions;
        if (interactions && interactions.hasEnoughData) {
            const hasPositive = (interactions.skillPairs?.length > 0) || (interactions.skillExperience?.length > 0);
            const hasNegative = interactions.antiPatterns?.length > 0;

            if (hasPositive || hasNegative) {
                html += `
                    <div class="patterns-section" style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: white; padding: 16px; border-radius: 8px;">
                        <h4 style="color: white; display: flex; align-items: center; gap: 8px; margin-bottom: 12px;">
                            <span>🔗</span> Feature Interactions
                            <span style="font-size: 0.75em; opacity: 0.8; font-weight: normal;">Valuable Combinations</span>
                        </h4>

                        ${interactions.skillPairs && interactions.skillPairs.length > 0 ? `
                            <div style="background: rgba(255, 255, 255, 0.15); padding: 12px; border-radius: 6px; margin-bottom: 10px;">
                                <strong style="display: block; margin-bottom: 8px;">💎 Powerful Skill Combinations</strong>
                                ${interactions.skillPairs.map(interaction => `
                                    <div style="background: rgba(255, 255, 255, 0.1); padding: 10px; border-radius: 4px; margin-bottom: 8px;">
                                        <div style="font-weight: 600; margin-bottom: 4px;">${DashboardUI.escapeHtml(interaction.feature)}</div>
                                        <div style="font-size: 0.85em; opacity: 0.9; line-height: 1.5;">
                                            ${interaction.acceptanceRate}% acceptance rate (${interaction.lift}x lift) | n=${interaction.sampleSize}
                                            <br>
                                            <span style="opacity: 0.8;">Performs ${Math.round((interaction.lift - 1) * 100)}% better than expected</span>
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        ` : ''}

                        ${interactions.skillExperience && interactions.skillExperience.length > 0 ? `
                            <div style="background: rgba(255, 255, 255, 0.15); padding: 12px; border-radius: 6px;">
                                <strong style="display: block; margin-bottom: 8px;">⭐ Skill + Experience Synergies</strong>
                                ${interactions.skillExperience.map(interaction => `
                                    <div style="background: rgba(255, 255, 255, 0.1); padding: 10px; border-radius: 4px; margin-bottom: 8px;">
                                        <div style="font-weight: 600; margin-bottom: 4px;">${DashboardUI.escapeHtml(interaction.feature)}</div>
                                        <div style="font-size: 0.85em; opacity: 0.9; line-height: 1.5;">
                                            ${interaction.acceptanceRate}% acceptance rate (${interaction.lift}x lift) | n=${interaction.sampleSize}
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        ` : ''}
                    </div>
                `;

                // Anti-patterns section (if any)
                if (interactions.antiPatterns && interactions.antiPatterns.length > 0) {
                    html += `
                        <div class="patterns-section" style="border-left: 4px solid #dc2626; background: #fef2f2; padding: 16px; border-radius: 6px;">
                            <h4 style="color: #dc2626; display: flex; align-items: center; gap: 8px; margin-bottom: 12px;">
                                <span>⛓️</span> Negative Combinations
                            </h4>
                            <p style="color: #991b1b; font-size: 0.9em; margin-bottom: 12px; line-height: 1.5;">
                                These combinations are associated with lower acceptance rates:
                            </p>
                            ${interactions.antiPatterns.map(interaction => `
                                <div style="background: white; padding: 12px; border-radius: 6px; border: 1px solid #fecaca; margin-bottom: 8px;">
                                    <div style="font-weight: 600; color: #991b1b; margin-bottom: 4px;">${DashboardUI.escapeHtml(interaction.feature)}</div>
                                    <div style="font-size: 0.85em; color: #7f1d1d; line-height: 1.5;">
                                        ${interaction.acceptanceRate}% acceptance rate (${interaction.lift}x lift) | n=${interaction.sampleSize}
                                        <br>
                                        <span style="opacity: 0.8;">Performs ${Math.round((1 - interaction.lift) * 100)}% worse than expected</span>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    `;
                }
            }
        }

        // Skill Synonym Suggestions
        const synonyms = patterns.skillSynonyms || [];
        if (synonyms.length > 0) {
            html += `
                <div class="patterns-section" style="background: linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%); color: white; padding: 16px; border-radius: 8px;">
                    <h4 style="color: white; display: flex; align-items: center; gap: 8px; margin-bottom: 12px;">
                        <span>🔤</span> Skill Synonym Suggestions
                        <span style="font-size: 0.75em; opacity: 0.8; font-weight: normal;">Auto-detected aliases</span>
                    </h4>
                    <p style="font-size: 0.9em; opacity: 0.9; margin-bottom: 12px; line-height: 1.5;">
                        These skills always appear together and might be synonyms. Consider adding them as aliases:
                    </p>

                    ${synonyms.map((syn, idx) => `
                        <div style="background: rgba(255, 255, 255, 0.15); padding: 12px; border-radius: 6px; margin-bottom: 10px;">
                            <div style="display: flex; justify-content: space-between; align-items: start; margin-bottom: 8px;">
                                <div style="flex: 1;">
                                    <div style="font-weight: 600; font-size: 1.1em; margin-bottom: 6px;">
                                        "${DashboardUI.escapeHtml(syn.skill1)}" ≈ "${DashboardUI.escapeHtml(syn.skill2)}"
                                    </div>
                                    <div style="font-size: 0.85em; opacity: 0.9; line-height: 1.5;">
                                        ${syn.coOccurrenceRate}% co-occurrence | ${syn.reason}
                                        <br>
                                        <span style="opacity: 0.8;">Appears in ${syn.skill1Count} and ${syn.skill2Count} resumes (together in ${syn.coCount})</span>
                                    </div>
                                </div>
                                <span style="background-color: ${syn.confidence.color}; color: white; padding: 4px 8px; border-radius: 4px; font-size: 0.75em; font-weight: 500; white-space: nowrap;">
                                    ${syn.confidence.level.toUpperCase()}
                                </span>
                            </div>
                            ${syn.isAbbreviation || syn.isSubstring ? `
                                <div style="background: rgba(255, 255, 255, 0.1); padding: 8px; border-radius: 4px; font-size: 0.85em; margin-top: 8px;">
                                    💡 <strong>Tip:</strong> ${syn.isAbbreviation
                                        ? `"${syn.skill1.length < syn.skill2.length ? syn.skill1 : syn.skill2}" appears to be an abbreviation`
                                        : `One term contains the other`
                                    }
                                </div>
                            ` : ''}
                        </div>
                    `).join('')}

                    <div style="background: rgba(255, 255, 255, 0.1); padding: 10px; border-radius: 4px; font-size: 0.85em; margin-top: 12px;">
                        💡 <strong>Note:</strong> Review these suggestions and add verified synonyms as aliases in your skill configuration to improve matching accuracy.
                    </div>
                </div>
            `;
        }

        // Stats summary
        html += `
            <div class="patterns-section">
                <h4>Training Summary</h4>
                <div class="info-list">
                    <div class="info-item">
                        <span class="info-label">Total Decisions:</span>
                        <span class="info-value">${stats.totalDecisions}</span>
                    </div>
                    <div class="info-item">
                        <span class="info-label">Shortlisted:</span>
                        <span class="info-value">${stats.shortlisted}</span>
                    </div>
                    <div class="info-item">
                        <span class="info-label">Rejected:</span>
                        <span class="info-value">${stats.rejected}</span>
                    </div>
                    <div class="info-item">
                        <span class="info-label">Model Version:</span>
                        <span class="info-value">${stats.modelVersion}</span>
                    </div>
                    ${stats.lastTrained ? `
                        <div class="info-item">
                            <span class="info-label">Last Trained:</span>
                            <span class="info-value">${DashboardUI.formatTimeAgo(stats.lastTrained)}</span>
                        </div>
                    ` : ''}
                </div>
            </div>
        `;

        content.innerHTML = html;
        document.getElementById('patternsModal').classList.remove('hidden');
    }

    // Show Apply Learned Thresholds preview
    function showApplyThresholdsPreview() {
        if (!currentRoleId) return;

        const recommended = Learner.getRecommendedThresholds(currentRoleId);

        if (!recommended) {
            App.showToast('Not enough learning data yet. Make at least 3 hiring decisions to generate threshold recommendations.', 'warning');
            return;
        }

        // Create a modal to show preview
        const confidenceColor = recommended.confidence === 'high' ? '#16a34a' : recommended.confidence === 'medium' ? '#ea580c' : '#dc2626';
        const confidenceLabel = recommended.confidence === 'high' ? 'High Confidence' : recommended.confidence === 'medium' ? 'Medium Confidence' : 'Low Confidence';

        const modalHtml = `
            <div id="thresholdPreviewModal" class="modal-overlay" style="display: flex;">
                <div class="modal-content" style="max-width: 600px;">
                    <div class="modal-header">
                        <h3>Apply Learned Thresholds</h3>
                        <button class="modal-close" onclick="document.getElementById('thresholdPreviewModal').remove();">&times;</button>
                    </div>
                    <div class="modal-body">
                        <div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 16px; border-radius: 8px; margin-bottom: 16px;">
                            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
                                <span style="font-size: 1.1em; font-weight: 600;">🎯 Recommendation Confidence</span>
                                <span style="background-color: ${confidenceColor}; padding: 4px 10px; border-radius: 4px; font-size: 0.9em; font-weight: 600;">
                                    ${confidenceLabel}
                                </span>
                            </div>
                            <div style="font-size: 0.9em; opacity: 0.9;">
                                Based on ${recommended.basedOnDecisions} hiring decisions
                            </div>
                        </div>

                        <div style="background: #f9fafb; padding: 16px; border-radius: 8px; margin-bottom: 16px;">
                            <h4 style="margin-bottom: 12px; color: #374151;">Threshold Changes</h4>
                            <div style="display: grid; grid-template-columns: 1fr auto 1fr; gap: 12px; align-items: center;">
                                <div>
                                    <div style="font-size: 0.85em; color: #6b7280; margin-bottom: 4px;">Current</div>
                                    <div style="font-size: 1.3em; font-weight: 600; color: #1f2937;">
                                        Shortlist: ${recommended.current.shortlist}<br>
                                        Reject: ${recommended.current.reject}
                                    </div>
                                </div>
                                <div style="font-size: 1.5em; color: #667eea;">→</div>
                                <div>
                                    <div style="font-size: 0.85em; color: #6b7280; margin-bottom: 4px;">Suggested</div>
                                    <div style="font-size: 1.3em; font-weight: 600; color: #667eea;">
                                        Shortlist: ${recommended.suggested.shortlist}<br>
                                        Reject: ${recommended.suggested.reject}
                                    </div>
                                </div>
                            </div>
                        </div>

                        ${recommended.impact.totalAffected > 0 ? `
                            <div style="background: #fef3c7; border-left: 4px solid #f59e0b; padding: 16px; border-radius: 6px; margin-bottom: 16px;">
                                <h4 style="margin-bottom: 12px; color: #92400e; display: flex; align-items: center; gap: 8px;">
                                    <span>📊</span> Impact Preview
                                </h4>
                                <div style="font-size: 0.9em; color: #78350f; line-height: 1.8;">
                                    ${recommended.impact.wouldShortlist > 0 ? `<div>✅ <strong>${recommended.impact.wouldShortlist}</strong> resume(s) would be newly shortlisted</div>` : ''}
                                    ${recommended.impact.wouldUnshortlist > 0 ? `<div>⬇️ <strong>${recommended.impact.wouldUnshortlist}</strong> resume(s) would no longer be shortlisted</div>` : ''}
                                    ${recommended.impact.wouldReject > 0 ? `<div>❌ <strong>${recommended.impact.wouldReject}</strong> resume(s) would be newly rejected</div>` : ''}
                                    ${recommended.impact.wouldUnreject > 0 ? `<div>⬆️ <strong>${recommended.impact.wouldUnreject}</strong> resume(s) would no longer be rejected</div>` : ''}
                                </div>
                            </div>
                        ` : `
                            <div style="background: #ecfdf5; border-left: 4px solid #10b981; padding: 16px; border-radius: 6px; margin-bottom: 16px;">
                                <div style="color: #065f46; font-size: 0.9em;">
                                    ✓ No resumes will change status with these thresholds
                                </div>
                            </div>
                        `}

                        <div style="background: #eff6ff; padding: 12px; border-radius: 6px; font-size: 0.85em; color: #1e40af; line-height: 1.6;">
                            💡 <strong>Tip:</strong> These thresholds are learned from your past hiring decisions. The system identifies the score ranges where you typically shortlist or reject candidates.
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button class="btn btn-secondary" onclick="document.getElementById('thresholdPreviewModal').remove();">Cancel</button>
                        <button class="btn btn-primary" id="confirmApplyThresholds">Apply Thresholds</button>
                    </div>
                </div>
            </div>
        `;

        // Add modal to DOM
        document.body.insertAdjacentHTML('beforeend', modalHtml);

        // Handle apply button
        document.getElementById('confirmApplyThresholds').addEventListener('click', () => {
            // Update the threshold inputs
            document.getElementById('shortlistThreshold').value = recommended.suggested.shortlist;
            document.getElementById('rejectThreshold').value = recommended.suggested.reject;

            // Close modal
            document.getElementById('thresholdPreviewModal').remove();

            // Show success message
            App.showToast('Thresholds updated! Don\'t forget to save your changes.', 'success');
        });
    }

    // Show AI Blend Recommendations
    function showAIBlendRecommendations() {
        if (!currentRoleId) return;

        const metrics = Learner.getAIAccuracyMetrics(currentRoleId);

        if (!metrics) {
            App.showToast('Not enough AI scoring data yet. Make at least 5 hiring decisions with AI analysis to generate recommendations.', 'warning');
            return;
        }

        // Create modal to show AI accuracy and recommendations
        const confidenceColor = metrics.confidence === 'high' ? '#16a34a' : metrics.confidence === 'medium' ? '#ea580c' : '#dc2626';
        const confidenceLabel = metrics.confidence === 'high' ? 'High Confidence' : metrics.confidence === 'medium' ? 'Medium Confidence' : 'Low Confidence';

        const accuracyColor = metrics.overallAccuracy >= 75 ? '#16a34a' : metrics.overallAccuracy >= 60 ? '#ea580c' : '#dc2626';

        const modalHtml = `
            <div id="aiBlendModal" class="modal-overlay" style="display: flex;">
                <div class="modal-content" style="max-width: 700px;">
                    <div class="modal-header">
                        <h3>AI Scoring Accuracy & Recommendations</h3>
                        <button class="modal-close" onclick="document.getElementById('aiBlendModal').remove();">&times;</button>
                    </div>
                    <div class="modal-body">
                        <div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 16px; border-radius: 8px; margin-bottom: 16px;">
                            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
                                <span style="font-size: 1.2em; font-weight: 600;">🤖 AI Performance Analysis</span>
                                <span style="background-color: ${confidenceColor}; padding: 4px 10px; border-radius: 4px; font-size: 0.9em; font-weight: 600;">
                                    ${confidenceLabel}
                                </span>
                            </div>
                            <div style="font-size: 0.9em; opacity: 0.9;">
                                Based on ${metrics.sampleSize} decisions with AI analysis
                            </div>
                        </div>

                        <div style="background: #f9fafb; padding: 16px; border-radius: 8px; margin-bottom: 16px;">
                            <h4 style="margin-bottom: 16px; color: #374151;">Accuracy Metrics</h4>
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 12px;">
                                <div style="background: white; padding: 12px; border-radius: 6px; border: 2px solid ${accuracyColor};">
                                    <div style="font-size: 0.85em; color: #6b7280; margin-bottom: 4px;">Overall Accuracy</div>
                                    <div style="font-size: 2em; font-weight: 700; color: ${accuracyColor};">
                                        ${metrics.overallAccuracy}%
                                    </div>
                                </div>
                                <div style="background: white; padding: 12px; border-radius: 6px; border: 1px solid #e5e7eb;">
                                    <div style="font-size: 0.85em; color: #6b7280; margin-bottom: 4px;">Separation</div>
                                    <div style="font-size: 2em; font-weight: 700; color: #667eea;">
                                        ${metrics.separation}pts
                                    </div>
                                    <div style="font-size: 0.75em; color: #6b7280; margin-top: 4px;">
                                        Avg Accepted: ${metrics.avgAIAccepted} | Rejected: ${metrics.avgAIRejected}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div style="background: #f0f9ff; border-left: 4px solid #0284c7; padding: 16px; border-radius: 6px; margin-bottom: 16px;">
                            <h4 style="margin-bottom: 12px; color: #075985;">💡 Recommendation</h4>
                            <p style="font-size: 0.95em; color: #0c4a6e; line-height: 1.6; margin-bottom: 12px;">
                                ${DashboardUI.escapeHtml(metrics.recommendation)}
                            </p>
                        </div>

                        <div style="background: #f9fafb; padding: 16px; border-radius: 8px; margin-bottom: 16px;">
                            <h4 style="margin-bottom: 12px; color: #374151;">Blend Weight Changes</h4>
                            <div style="display: grid; grid-template-columns: 1fr auto 1fr; gap: 12px; align-items: center;">
                                <div>
                                    <div style="font-size: 0.85em; color: #6b7280; margin-bottom: 4px;">Current</div>
                                    <div style="font-size: 1.2em; font-weight: 600; color: #1f2937;">
                                        Statistical: ${metrics.current.statisticalWeight}%<br>
                                        AI: ${metrics.current.aiWeight}%
                                    </div>
                                </div>
                                <div style="font-size: 1.5em; color: #667eea;">→</div>
                                <div>
                                    <div style="font-size: 0.85em; color: #6b7280; margin-bottom: 4px;">Recommended</div>
                                    <div style="font-size: 1.2em; font-weight: 600; color: #667eea;">
                                        Statistical: ${metrics.recommendedBlend.statisticalWeight}%<br>
                                        AI: ${metrics.recommendedBlend.aiWeight}%
                                    </div>
                                </div>
                            </div>
                        </div>

                        ${metrics.thresholdMetrics && metrics.thresholdMetrics.length > 0 ? `
                            <div style="background: white; padding: 12px; border-radius: 6px; border: 1px solid #e5e7eb;">
                                <h4 style="margin-bottom: 12px; color: #374151; font-size: 0.9em;">Performance at Different Thresholds</h4>
                                <table style="width: 100%; font-size: 0.85em;">
                                    <thead>
                                        <tr style="border-bottom: 1px solid #e5e7eb;">
                                            <th style="padding: 6px; text-align: left; color: #6b7280;">Threshold</th>
                                            <th style="padding: 6px; text-align: center; color: #6b7280;">Accuracy</th>
                                            <th style="padding: 6px; text-align: center; color: #6b7280;">Precision</th>
                                            <th style="padding: 6px; text-align: center; color: #6b7280;">Recall</th>
                                            <th style="padding: 6px; text-align: center; color: #6b7280;">F1</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${metrics.thresholdMetrics.map(m => `
                                            <tr style="border-bottom: 1px solid #f3f4f6;">
                                                <td style="padding: 6px; font-weight: ${m.threshold === metrics.bestThreshold ? 'bold' : 'normal'};">
                                                    ${m.threshold}${m.threshold === metrics.bestThreshold ? ' ⭐' : ''}
                                                </td>
                                                <td style="padding: 6px; text-align: center;">${m.accuracy}%</td>
                                                <td style="padding: 6px; text-align: center;">${m.precision}%</td>
                                                <td style="padding: 6px; text-align: center;">${m.recall}%</td>
                                                <td style="padding: 6px; text-align: center;">${m.f1Score}%</td>
                                            </tr>
                                        `).join('')}
                                    </tbody>
                                </table>
                            </div>
                        ` : ''}
                    </div>
                    <div class="modal-footer">
                        <button class="btn btn-secondary" onclick="document.getElementById('aiBlendModal').remove();">Cancel</button>
                        ${metrics.isDifferent ? `
                            <button class="btn btn-primary" id="confirmApplyBlend">Apply Recommended Blend</button>
                        ` : `
                            <button class="btn btn-primary" disabled style="opacity: 0.5; cursor: not-allowed;">Already Using Recommended Blend</button>
                        `}
                    </div>
                </div>
            </div>
        `;

        // Add modal to DOM
        document.body.insertAdjacentHTML('beforeend', modalHtml);

        // Handle apply button
        if (metrics.isDifferent) {
            document.getElementById('confirmApplyBlend').addEventListener('click', () => {
                // Update the blend weight inputs
                document.getElementById('statisticalWeight').value = metrics.recommendedBlend.statisticalWeight;
                document.getElementById('aiWeight').value = metrics.recommendedBlend.aiWeight;

                // Trigger blend display update
                const event = new Event('input');
                document.getElementById('statisticalWeight').dispatchEvent(event);

                // Close modal
                document.getElementById('aiBlendModal').remove();

                // Show success message
                App.showToast(`Blend updated to ${metrics.recommendedBlend.aiWeight}% AI / ${metrics.recommendedBlend.statisticalWeight}% Statistical. Don't forget to save!`, 'success');
            });
        }
    }

    // Reset learning
    function resetLearning() {
        if (!currentRoleId) return;

        if (confirm('Are you sure you want to reset all learning data for this role? This cannot be undone.')) {
            Learner.resetLearning(currentRoleId);
            updateLearningStatus(currentRoleId);
            App.showToast('Learning data reset', 'success');
        }
    }

    // Initialize
    function init() {
        // Prevent multiple initializations
        if (initialized) {
            return;
        }

        // Back button
        document.getElementById('roleBackBtn').addEventListener('click', () => {
            App.showDashboard();
        });

        // Save button
        document.getElementById('saveRoleBtn').addEventListener('click', saveRole);

        // Delete button
        document.getElementById('deleteRoleBtn').addEventListener('click', deleteRole);

        // Blend weight inputs - update display on change
        const updateBlendDisplay = () => {
            const statWeight = parseFloat(document.getElementById('statisticalWeight').value) || 0;
            const aiWeight = parseFloat(document.getElementById('aiWeight').value) || 0;
            const total = statWeight + aiWeight;

            if (total > 0) {
                const normalizedStat = Math.round((statWeight / total) * 100);
                const normalizedAi = Math.round((aiWeight / total) * 100);

                // Find the help text element and update it
                const helpText = document.querySelector('.card-body [style*="font-size: 12px"]');
                if (helpText) {
                    helpText.innerHTML = `💡 Normalized: <strong>${normalizedStat}% Statistical</strong> + <strong>${normalizedAi}% AI</strong>`;
                }
            }
        };

        document.getElementById('statisticalWeight').addEventListener('input', updateBlendDisplay);
        document.getElementById('aiWeight').addEventListener('input', updateBlendDisplay);

        // Apply Learned Thresholds button
        document.getElementById('applyLearnedThresholdsBtn').addEventListener('click', showApplyThresholdsPreview);

        // Apply AI-Recommended Blend button
        document.getElementById('applyAIBlendBtn').addEventListener('click', showAIBlendRecommendations);

        // Store current AI suggestions for modal
        let pendingSuggestions = null;

        // AI Suggestions Modal handlers
        const aiSuggestionsModal = document.getElementById('aiSuggestionsModal');
        const closeAiSuggestionsModal = document.getElementById('closeAiSuggestionsModal');
        const rejectAiSuggestionsBtn = document.getElementById('rejectAiSuggestionsBtn');
        const acceptAiSuggestionsBtn = document.getElementById('acceptAiSuggestionsBtn');

        const hideAiSuggestionsModal = () => {
            aiSuggestionsModal.classList.add('hidden');
            pendingSuggestions = null;
        };

        const showAiSuggestionsModal = (suggestions) => {
            pendingSuggestions = suggestions;

            // Populate modal with suggestions
            // 1. Reasoning
            document.getElementById('aiReasoningText').textContent = suggestions.reasoning || 'No reasoning provided.';

            // 2. Skills
            const skillsCount = document.getElementById('skillsCount');
            skillsCount.textContent = suggestions.skills.length;

            const skillsList = document.getElementById('aiSkillsList');
            skillsList.innerHTML = suggestions.skills.map((skill, index) => {
                // Handle both old format (strings) and new format (objects)
                let skillName, skillAliases, skillWeight;

                if (typeof skill === 'string') {
                    skillName = skill;
                    skillAliases = '';
                    // Calculate varied weight: first skills get higher weight
                    skillWeight = Math.max(40, 70 - (index * 5));
                } else {
                    skillName = skill.name;
                    // Handle aliases - could be string or array
                    if (skill.aliases) {
                        if (Array.isArray(skill.aliases)) {
                            skillAliases = skill.aliases.join(', ');
                        } else if (typeof skill.aliases === 'string') {
                            skillAliases = skill.aliases;
                        } else {
                            skillAliases = '';
                        }
                    } else {
                        skillAliases = '';
                    }
                    // Calculate varied weight
                    skillWeight = Math.max(40, 70 - (index * 5));
                }

                return `
                    <div class="ai-skill-item">
                        <div class="ai-skill-header">
                            <span class="ai-skill-name">${DashboardUI.escapeHtml(skillName)}</span>
                            <span class="ai-skill-weight">${skillWeight}%</span>
                        </div>
                        ${skillAliases ? `<div class="ai-skill-aliases">${DashboardUI.escapeHtml(skillAliases)}</div>` : ''}
                    </div>
                `;
            }).join('');

            // 3. Keywords
            const keywordsSection = document.getElementById('keywordsSection');
            if (suggestions.keywords && suggestions.keywords.length > 0) {
                keywordsSection.style.display = 'block';
                document.getElementById('keywordsCount').textContent = suggestions.keywords.length;

                const keywordsList = document.getElementById('aiKeywordsList');
                keywordsList.innerHTML = suggestions.keywords.map(keyword =>
                    `<div class="ai-keyword-item">${DashboardUI.escapeHtml(keyword)}</div>`
                ).join('');
            } else {
                keywordsSection.style.display = 'none';
            }

            // 4. Weightages
            if (suggestions.weightages) {
                const weightagesGrid = document.getElementById('aiWeightagesGrid');
                weightagesGrid.innerHTML = `
                    <div class="weightage-item">
                        <span class="weightage-label">Skills</span>
                        <span class="weightage-value">${suggestions.weightages.skills}</span>
                    </div>
                    <div class="weightage-item">
                        <span class="weightage-label">Experience</span>
                        <span class="weightage-value">${suggestions.weightages.experience}</span>
                    </div>
                    <div class="weightage-item">
                        <span class="weightage-label">Education</span>
                        <span class="weightage-value">${suggestions.weightages.education}</span>
                    </div>
                    <div class="weightage-item">
                        <span class="weightage-label">Keywords</span>
                        <span class="weightage-value">${suggestions.weightages.keywords || suggestions.weightages.other}</span>
                    </div>
                `;
            }

            // Show modal
            aiSuggestionsModal.classList.remove('hidden');
        };

        closeAiSuggestionsModal.addEventListener('click', hideAiSuggestionsModal);
        rejectAiSuggestionsBtn.addEventListener('click', hideAiSuggestionsModal);

        // Close modal when clicking backdrop
        aiSuggestionsModal.querySelector('.modal-backdrop').addEventListener('click', hideAiSuggestionsModal);

        acceptAiSuggestionsBtn.addEventListener('click', async () => {
            if (!pendingSuggestions) return;

            try {
                // Save role first if it's new
                if (!currentRoleId) {
                    await saveRole();
                }

                const role = RoleManager.get(currentRoleId);

                // Add each suggested skill with varied weights
                pendingSuggestions.skills.forEach((skill, index) => {
                    const skillId = 'skill_' + Date.now() + '_' + index;

                    // Handle both old format (strings) and new format (objects)
                    let skillName, skillAliases;
                    if (typeof skill === 'string') {
                        skillName = skill;
                        skillAliases = '';
                    } else {
                        skillName = skill.name;
                        // Handle aliases - could be string or array
                        if (skill.aliases) {
                            if (Array.isArray(skill.aliases)) {
                                skillAliases = skill.aliases.join(', ');
                            } else if (typeof skill.aliases === 'string') {
                                skillAliases = skill.aliases;
                            } else {
                                skillAliases = '';
                            }
                        } else {
                            skillAliases = '';
                        }
                    }

                    // Calculate varied weight: first skills get higher weight (70, 65, 60, 55, 50...)
                    const skillWeight = Math.max(40, 70 - (index * 5));

                    const newSkill = {
                        id: skillId,
                        name: skillName,
                        aliases: skillAliases,
                        weight: skillWeight,
                        required: index < 3 // First 3 are required
                    };

                    role.criteria.skills = role.criteria.skills || [];
                    role.criteria.skills.push(newSkill);
                });

                // Add suggested keywords if present
                if (pendingSuggestions.keywords && pendingSuggestions.keywords.length > 0) {
                    // Initialize keywords array if not exists
                    role.criteria.keywords = role.criteria.keywords || [];

                    // Add each keyword as an object with term and weight
                    pendingSuggestions.keywords.forEach(keyword => {
                        // Avoid duplicates (handle both string and object formats)
                        const exists = role.criteria.keywords.some(k => {
                            const existingTerm = typeof k === 'string' ? k : k.term;
                            return existingTerm.toLowerCase() === keyword.toLowerCase();
                        });

                        if (!exists) {
                            role.criteria.keywords.push({
                                term: keyword,
                                weight: 50 // Default weight for keywords
                            });
                        }
                    });
                }

                // Update weightages if suggested
                if (pendingSuggestions.weightages) {
                    role.weights = pendingSuggestions.weightages;
                }

                // Save updated role
                await RoleManager.update(currentRoleId, role);

                // Reload the form to show new skills and keywords
                loadRole(currentRoleId);

                const addedCount = pendingSuggestions.skills.length + (pendingSuggestions.keywords?.length || 0);
                const itemsText = pendingSuggestions.keywords && pendingSuggestions.keywords.length > 0
                    ? `${pendingSuggestions.skills.length} skills and ${pendingSuggestions.keywords.length} keywords`
                    : `${pendingSuggestions.skills.length} skills`;
                App.showToast(`✓ Added ${itemsText}!`, 'success');

                // Hide modal
                hideAiSuggestionsModal();
            } catch (error) {
                App.showToast('Failed to add suggestions', 'error');
            }
        });

        // AI Suggest Skills button
        document.getElementById('aiSuggestSkillsBtn').addEventListener('click', async () => {
            const roleName = document.getElementById('roleName').value.trim();
            const roleDescription = document.getElementById('roleDescription').value.trim();

            if (!roleName) {
                App.showToast('Please enter a role name first', 'warning');
                return;
            }

            try {
                App.showLoading('Getting AI suggestions...');

                // Get AI suggestions
                const suggestions = await ClaudeService.suggestRoleSkills(roleName, roleDescription);

                App.hideLoading();

                // Show custom modal instead of confirm() dialog
                showAiSuggestionsModal(suggestions);
            } catch (error) {
                App.hideLoading();
                App.showToast('Failed to get AI suggestions. Check backend is running.', 'error');
            }
        });

        // Add skill button
        document.getElementById('addSkillBtn').addEventListener('click', async () => {
            if (!currentRoleId) {
                // Save role first if new
                const name = document.getElementById('roleName').value.trim();
                if (!name) {
                    App.showToast('Please enter a role name first', 'warning');
                    return;
                }
                await saveRole();
            }
            showSkillModal();
        });

        // Skill modal handlers
        document.getElementById('closeSkillModal').addEventListener('click', hideSkillModal);
        document.getElementById('cancelSkillBtn').addEventListener('click', hideSkillModal);
        document.getElementById('saveSkillBtn').addEventListener('click', saveSkill);
        document.querySelector('#skillModal .modal-backdrop').addEventListener('click', hideSkillModal);

        // Skill weight slider
        document.getElementById('skillWeight').addEventListener('input', (e) => {
            document.getElementById('skillWeightValue').textContent = e.target.value;
        });

        // Learning buttons
        document.getElementById('viewPatternsBtn').addEventListener('click', showPatternsModal);
        document.getElementById('resetLearningBtn').addEventListener('click', resetLearning);

        // Patterns modal handlers
        document.getElementById('closePatternsModal').addEventListener('click', () => {
            document.getElementById('patternsModal').classList.add('hidden');
        });
        document.getElementById('closePatternsBtn').addEventListener('click', () => {
            document.getElementById('patternsModal').classList.add('hidden');
        });
        document.querySelector('#patternsModal .modal-backdrop').addEventListener('click', () => {
            document.getElementById('patternsModal').classList.add('hidden');
        });

        // New role button
        document.getElementById('newRoleBtn').addEventListener('click', () => {
            App.showRoleEditor();
        });

        initialized = true;
    }

    // Public API
    return {
        init,
        show,
        loadRole,
        clearForm,
        showSkillModal,
        hideSkillModal,
        showPatternsModal
    };
})();

// Make RoleEditorUI available globally
window.RoleEditorUI = RoleEditorUI;
