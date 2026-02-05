/* ==========================================================================
   Resume Screener - Role Manager Module
   CRUD operations for role/profile management
   ========================================================================== */

const RoleManager = (function() {
    'use strict';

    const STORAGE_KEY = 'roles';

    // Generate unique ID
    function generateId() {
        return 'role_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }

    // Generate skill ID
    function generateSkillId() {
        return 'skill_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    }

    // Get all roles
    function getAll() {
        return Storage.get(STORAGE_KEY, []);
    }

    // Save all roles
    function saveAll(roles, options = {}) {
        Storage.set(STORAGE_KEY, roles, options);  // Pass through options
        EventBus.emit('roles:changed', { roles });
    }

    // Get role by ID
    function get(id) {
        const roles = getAll();
        return roles.find(r => r.id === id) || null;
    }

    // Create new role
    async function create(roleData) {
        const roles = getAll();

        const newRole = {
            id: generateId(),
            name: roleData.name || 'New Role',
            description: roleData.description || '',
            department: roleData.department || '',
            createdAt: Date.now(),
            updatedAt: Date.now(),

            criteria: {
                skills: (roleData.criteria?.skills || []).map(skill => ({
                    id: skill.id || generateSkillId(),
                    name: skill.name,
                    category: skill.category || 'technical',
                    weight: skill.weight || 50,
                    required: skill.required || false,
                    minimumProficiency: skill.minimumProficiency || 'intermediate',
                    aliases: skill.aliases || []
                })),
                experience: {
                    minYears: roleData.criteria?.experience?.minYears || 0,
                    maxYears: roleData.criteria?.experience?.maxYears || 20,
                    weight: roleData.criteria?.experience?.weight || 20
                },
                education: {
                    requiredLevel: roleData.criteria?.education?.requiredLevel || 'none',
                    preferredFields: roleData.criteria?.education?.preferredFields || [],
                    weight: roleData.criteria?.education?.weight || 15
                },
                keywords: roleData.criteria?.keywords || []
            },

            scoring: {
                shortlistThreshold: roleData.scoring?.shortlistThreshold ||
                    Config.DEFAULT_THRESHOLDS.shortlist,
                autoRejectThreshold: roleData.scoring?.autoRejectThreshold ||
                    Config.DEFAULT_THRESHOLDS.autoReject,
                passingRequiredSkills: roleData.scoring?.passingRequiredSkills ||
                    Config.DEFAULT_THRESHOLDS.requiredSkillsMin,
                // Blended score weights (Statistical vs AI)
                statisticalWeight: roleData.scoring?.statisticalWeight ?? 50,
                aiWeight: roleData.scoring?.aiWeight ?? 50
            },

            learnedAdjustments: {
                skillWeightModifiers: {},
                keywordBoosts: {},
                lastUpdated: null
            }
        };

        roles.push(newRole);
        saveAll(roles); // Cache in localStorage

        // Sync to Firebase
        if (window.DataSync && window.DataSync.isEnabled()) {
            await window.DataSync.saveRole(newRole);
        }

        EventBus.emit('role:created', newRole);
        return newRole;
    }

    // Update role
    async function update(id, updates) {
        const roles = getAll();
        const index = roles.findIndex(r => r.id === id);

        if (index === -1) {
            return null;
        }

        // Deep merge for nested objects
        const existingRole = roles[index];
        const updatedRole = {
            ...existingRole,
            ...updates,
            updatedAt: Date.now()
        };

        // Handle nested criteria merge
        if (updates.criteria) {
            updatedRole.criteria = {
                ...existingRole.criteria,
                ...updates.criteria
            };

            if (updates.criteria.experience) {
                updatedRole.criteria.experience = {
                    ...existingRole.criteria.experience,
                    ...updates.criteria.experience
                };
            }

            if (updates.criteria.education) {
                updatedRole.criteria.education = {
                    ...existingRole.criteria.education,
                    ...updates.criteria.education
                };
            }
        }

        // Handle nested scoring merge
        if (updates.scoring) {
            updatedRole.scoring = {
                ...existingRole.scoring,
                ...updates.scoring
            };
        }

        roles[index] = updatedRole;
        saveAll(roles, { forceSync: true }); // Force synchronous write for role updates

        // Force cache invalidation to ensure fresh reads
        Storage.invalidateCache(STORAGE_KEY);

        // Sync to Firebase
        if (window.DataSync && window.DataSync.isEnabled()) {
            try {
                await window.DataSync.saveRole(updatedRole);
            } catch (error) {
                // Don't fail the update if Firebase fails
            }
        }

        EventBus.emit('role:updated', updatedRole);
        return updatedRole;
    }

    // Delete role
    async function remove(id) {
        const roles = getAll();
        const index = roles.findIndex(r => r.id === id);

        if (index === -1) {
            return false;
        }

        // First, delete all resumes associated with this role (cascading delete)
        if (window.ResumeManager && typeof window.ResumeManager.removeByRole === 'function') {
            const result = await window.ResumeManager.removeByRole(id);
        }

        const removed = roles.splice(index, 1)[0];
        saveAll(roles); // Update cache

        // Also remove associated training data
        Storage.remove(`training_${id}`);

        // Sync deletion to Firebase
        if (window.DataSync && window.DataSync.isEnabled()) {
            await window.DataSync.deleteRole(id);
        }

        EventBus.emit('role:deleted', removed);
        return true;
    }

    // Clone an existing role
    function clone(id, newName) {
        const role = get(id);
        if (!role) return null;

        const clonedData = {
            ...role,
            name: newName || `${role.name} (Copy)`,
            learnedAdjustments: {
                skillWeightModifiers: {},
                keywordBoosts: {},
                lastUpdated: null
            }
        };

        // Remove id to generate new one
        delete clonedData.id;
        delete clonedData.createdAt;
        delete clonedData.updatedAt;

        return create(clonedData);
    }

    // Add skill to role
    function addSkill(roleId, skillData) {
        const role = get(roleId);
        if (!role) return null;

        const newSkill = {
            id: generateSkillId(),
            name: skillData.name,
            category: skillData.category || 'technical',
            weight: skillData.weight || 50,
            required: skillData.required || false,
            minimumProficiency: skillData.minimumProficiency || 'intermediate',
            aliases: skillData.aliases || []
        };

        role.criteria.skills.push(newSkill);

        return update(roleId, { criteria: role.criteria });
    }

    // Update skill in role
    async function updateSkill(roleId, skillId, updates) {
        const role = get(roleId);
        if (!role) return null;

        const skillIndex = role.criteria.skills.findIndex(s => s.id === skillId);
        if (skillIndex === -1) return null;

        role.criteria.skills[skillIndex] = {
            ...role.criteria.skills[skillIndex],
            ...updates
        };

        const updated = await update(roleId, { criteria: role.criteria });
        Storage.invalidateCache(STORAGE_KEY);  // Explicit invalidation
        return updated;
    }

    // Remove skill from role
    function removeSkill(roleId, skillId) {
        const role = get(roleId);
        if (!role) return null;

        role.criteria.skills = role.criteria.skills.filter(s => s.id !== skillId);

        return update(roleId, { criteria: role.criteria });
    }

    // Add keyword to role
    function addKeyword(roleId, keywordData) {
        const role = get(roleId);
        if (!role) return null;

        const newKeyword = {
            term: keywordData.term,
            weight: keywordData.weight || 10,
            context: keywordData.context || ''
        };

        if (!role.criteria.keywords) {
            role.criteria.keywords = [];
        }

        role.criteria.keywords.push(newKeyword);

        return update(roleId, { criteria: role.criteria });
    }

    // Remove keyword from role
    function removeKeyword(roleId, term) {
        const role = get(roleId);
        if (!role) return null;

        // Handle both string (legacy) and object format
        role.criteria.keywords = (role.criteria.keywords || []).filter(k => {
            const keywordTerm = typeof k === 'string' ? k : k.term;
            return keywordTerm !== term;
        });

        return update(roleId, { criteria: role.criteria });
    }

    // Update learned adjustments
    async function updateLearnedAdjustments(roleId, adjustments) {
        const role = get(roleId);
        if (!role) return null;

        return await update(roleId, {
            learnedAdjustments: {
                ...role.learnedAdjustments,
                ...adjustments,
                lastUpdated: Date.now()
            }
        });
    }

    // Reset learned adjustments
    async function resetLearning(roleId) {
        return await update(roleId, {
            learnedAdjustments: {
                skillWeightModifiers: {},
                keywordBoosts: {},
                lastUpdated: null
            }
        });
    }

    // Export role as JSON
    function exportRole(id) {
        const role = get(id);
        if (!role) return null;

        const exportData = {
            ...role,
            exportedAt: new Date().toISOString(),
            version: Config.APP_VERSION
        };

        return JSON.stringify(exportData, null, 2);
    }

    // Import role from JSON
    function importRole(jsonString) {
        try {
            const roleData = JSON.parse(jsonString);

            // Remove import-specific fields
            delete roleData.id;
            delete roleData.createdAt;
            delete roleData.updatedAt;
            delete roleData.exportedAt;
            delete roleData.version;

            return create(roleData);
        } catch (error) {
            return null;
        }
    }

    // Get suggested skills based on role name
    function suggestSkills(roleName) {
        const lowerName = roleName.toLowerCase();
        const suggestions = [];

        // Frontend/UI roles
        if (lowerName.includes('frontend') || lowerName.includes('ui') ||
            lowerName.includes('react') || lowerName.includes('angular')) {
            suggestions.push(
                { name: 'JavaScript', weight: 90, required: true },
                { name: 'HTML', weight: 80, required: true },
                { name: 'CSS', weight: 80, required: true },
                { name: 'React', weight: 85, required: false },
                { name: 'TypeScript', weight: 70, required: false },
                { name: 'Git', weight: 60, required: true }
            );
        }

        // Backend roles
        if (lowerName.includes('backend') || lowerName.includes('server') ||
            lowerName.includes('api')) {
            suggestions.push(
                { name: 'Node.js', weight: 85, required: false },
                { name: 'Python', weight: 80, required: false },
                { name: 'REST API', weight: 90, required: true },
                { name: 'SQL', weight: 75, required: true },
                { name: 'Git', weight: 60, required: true }
            );
        }

        // Full stack roles
        if (lowerName.includes('full stack') || lowerName.includes('fullstack')) {
            suggestions.push(
                { name: 'JavaScript', weight: 90, required: true },
                { name: 'Node.js', weight: 80, required: true },
                { name: 'React', weight: 75, required: false },
                { name: 'SQL', weight: 70, required: true },
                { name: 'REST API', weight: 80, required: true },
                { name: 'Git', weight: 60, required: true }
            );
        }

        // Data Science / ML roles
        if (lowerName.includes('data') || lowerName.includes('machine learning') ||
            lowerName.includes('ml') || lowerName.includes('ai')) {
            suggestions.push(
                { name: 'Python', weight: 95, required: true },
                { name: 'Machine Learning', weight: 90, required: true },
                { name: 'SQL', weight: 70, required: true },
                { name: 'TensorFlow', weight: 60, required: false },
                { name: 'PyTorch', weight: 60, required: false }
            );
        }

        // DevOps / Cloud roles
        if (lowerName.includes('devops') || lowerName.includes('cloud') ||
            lowerName.includes('sre') || lowerName.includes('infrastructure')) {
            suggestions.push(
                { name: 'AWS', weight: 85, required: false },
                { name: 'Docker', weight: 90, required: true },
                { name: 'Kubernetes', weight: 80, required: false },
                { name: 'Linux', weight: 85, required: true },
                { name: 'CI/CD', weight: 80, required: true },
                { name: 'Terraform', weight: 70, required: false }
            );
        }

        return suggestions;
    }

    // Get statistics for a role
    function getStats(roleId) {
        const role = get(roleId);
        if (!role) return null;

        const resumes = ResumeManager.getByRole(roleId);
        const stats = {
            totalResumes: resumes.length,
            pending: 0,
            shortlisted: 0,
            rejected: 0,
            averageScore: 0,
            skillCount: role.criteria.skills.length,
            requiredSkillCount: role.criteria.skills.filter(s => s.required).length
        };

        let totalScore = 0;
        resumes.forEach(resume => {
            const evaluation = resume.evaluations[roleId];
            if (evaluation) {
                totalScore += evaluation.score || 0;
                switch (evaluation.status) {
                    case 'shortlisted':
                        stats.shortlisted++;
                        break;
                    case 'rejected':
                        stats.rejected++;
                        break;
                    default:
                        stats.pending++;
                }
            }
        });

        stats.averageScore = stats.totalResumes > 0
            ? Math.round(totalScore / stats.totalResumes)
            : 0;

        return stats;
    }

    // Public API
    return {
        getAll,
        get,
        create,
        update,
        remove,
        clone,
        addSkill,
        updateSkill,
        removeSkill,
        addKeyword,
        removeKeyword,
        updateLearnedAdjustments,
        resetLearning,
        exportRole,
        importRole,
        suggestSkills,
        getStats
    };
})();

// Make RoleManager available globally
window.RoleManager = RoleManager;
