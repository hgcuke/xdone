/**
 * xdone - 前端应用逻辑
 */

// ========== 全局状态 ==========
const state = {
    lists: [],
    tasks: [],
    currentListId: null,
    filter: 'all', // all, pending, completed
    editingTaskId: null,
    newTaskPriority: 0,
    selectedTag: null, // null 表示显示全部
    expandedTasks: new Set(), // 存储展开的任务ID
    subtasksCache: {}, // 缓存子任务数据
    isSettingsView: false // 是否在设置页
};

// ========== API 封装 ==========
function getAuthHeaders() {
    const token = localStorage.getItem('xdone_token');
    const headers = { 'Content-Type': 'application/json' };
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
}

async function handleAuthError(response) {
    if (response.status === 401) {
        const data = await response.json();
        if (data.auth_required) {
            // 清除 token 并跳转到登录页
            localStorage.removeItem('xdone_token');
            window.location.href = '/login';
            return null;
        }
    }
    return response;
}

const api = {
    async get(url) {
        const response = await fetch(url, { headers: getAuthHeaders() });
        const handled = await handleAuthError(response);
        if (!handled) return {};
        return handled.json();
    },

    async post(url, data) {
        const response = await fetch(url, {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify(data)
        });
        const handled = await handleAuthError(response);
        if (!handled) return {};
        return handled.json();
    },

    async put(url, data) {
        const response = await fetch(url, {
            method: 'PUT',
            headers: getAuthHeaders(),
            body: JSON.stringify(data)
        });
        const handled = await handleAuthError(response);
        if (!handled) return {};
        return handled.json();
    },

    async delete(url) {
        const response = await fetch(url, {
            method: 'DELETE',
            headers: getAuthHeaders()
        });
        const handled = await handleAuthError(response);
        if (!handled) return {};
        return handled.json();
    }
};

// ========== 列表操作 ==========
async function loadLists() {
    state.lists = await api.get('/api/lists');
    renderLists();
}

function renderLists() {
    const container = document.getElementById('lists-container');
    container.innerHTML = '';
    
    // 根据选中的标签筛选列表
    const filteredLists = state.selectedTag 
        ? state.lists.filter(list => list.tag === state.selectedTag)
        : state.lists;
    
    filteredLists.forEach(list => {
        const li = document.createElement('li');
        li.className = `list-item ${list.id === state.currentListId ? 'active' : ''}`;
        li.dataset.id = list.id;

        li.innerHTML = `
            <span class="list-name">${escapeHtml(list.name)}</span>
            <span class="list-count">${list.stats.pending || 0}</span>
            <button class="btn-list-more" data-id="${list.id}" title="更多">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 3C11.175 3 10.5 3.675 10.5 4.5C10.5 5.325 11.175 6 12 6C12.825 6 13.5 5.325 13.5 4.5C13.5 3.675 12.825 3 12 3ZM12 18C11.175 18 10.5 18.675 10.5 19.5C10.5 20.325 11.175 21 12 21C12.825 21 13.5 20.325 13.5 19.5C13.5 18.675 12.825 18 12 18ZM12 10.5C11.175 10.5 10.5 11.175 10.5 12C10.5 12.825 11.175 13.5 12 13.5C12.825 13.5 13.5 12.825 13.5 12C13.5 11.175 12.825 10.5 12 10.5Z"/>
                </svg>
            </button>
        `;
        li.addEventListener('click', () => selectList(list.id));

        // 更多按钮点击事件
        const moreBtn = li.querySelector('.btn-list-more');
        moreBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            showContextMenu(e, list.id);
        });

        container.appendChild(li);
    });
}

async function selectList(listId) {
    state.currentListId = listId;
    renderLists();
    await loadTasks();
    updateCurrentListName();
    showTasksView();
    
    // 移除设置按钮的高亮状态
    const btnSettings = document.getElementById('btn-settings');
    if (btnSettings) {
        btnSettings.classList.remove('active');
    }
}

function updateCurrentListName() {
    const list = state.lists.find(l => l.id === state.currentListId);
    const nameEl = document.getElementById('current-list-name');
    nameEl.textContent = list ? list.name : '全部任务';
}

async function createList(name, tag) {
    await api.post('/api/lists', { name, tag });
    await loadLists();
    // 选中新创建的列表
    const newList = state.lists[state.lists.length - 1];
    if (newList) selectList(newList.id);
}

async function deleteList(listId) {
    if (state.lists.length <= 1) {
        alert('不能删除最后一个项目');
        return;
    }
    if (!confirm('确定要删除这个项目吗？其中的任务也会被删除。')) return;

    await api.delete(`/api/lists/${listId}`);
    await loadLists();
    if (state.currentListId === listId) {
        selectList(state.lists[0]?.id || null);
    }
}

async function clearCompletedTasks(listId) {
    const list = state.lists.find(l => l.id === listId);
    const completedCount = list?.stats?.completed || 0;

    if (completedCount === 0) {
        alert('该项目没有已完成的任务');
        return;
    }

    if (!confirm(`确定要清除 ${completedCount} 个已完成的任务吗？`)) return;

    const result = await api.post(`/api/lists/${listId}/clear`, {});
    await loadTasks();
    await loadLists();

    if (result.deleted > 0) {
        console.log(`已清除 ${result.deleted} 个任务`);
    }
}

// ========== 任务操作 ==========
async function loadTasks() {
    const params = new URLSearchParams();
    if (state.currentListId) params.append('list_id', state.currentListId);
    if (state.filter !== 'all') {
        params.append('completed', state.filter === 'completed');
    }
    
    state.tasks = await api.get(`/api/tasks?${params}`);
    renderTasks();
    
    // 获取所有任务的统计信息（不带 completed 过滤）
    const statsParams = new URLSearchParams();
    if (state.currentListId) statsParams.append('list_id', state.currentListId);
    
    const allTasks = await api.get(`/api/tasks?${statsParams}`);
    const all = allTasks.length;
    const completed = allTasks.filter(t => t.completed).length;
    const pending = all - completed;
    updateFilterCounts(all, pending, completed);
    
    // 刷新侧边栏列表统计
    await loadLists();
}

function renderTasks() {
    const container = document.getElementById('tasks-list');
    const emptyState = document.getElementById('empty-state');
    
    container.innerHTML = '';
    
    if (state.tasks.length === 0) {
        container.style.display = 'none';
        emptyState.style.display = 'flex';
        return;
    }
    
    container.style.display = 'block';
    emptyState.style.display = 'none';
    
    state.tasks.forEach(task => {
        const li = document.createElement('li');
        li.className = `task-item ${task.completed ? 'completed' : ''}`;
        li.dataset.id = task.id;
        
        const priorityClass = getPriorityClass(task.priority);
        const dueDateHtml = task.completed ? '' : formatDueDate(task.due_date);
        const hasSubtasks = task.subtask_stats && task.subtask_stats.total > 0;
        const subtaskCountBadge = hasSubtasks
            ? `<span class="subtask-count-badge">${task.subtask_stats.completed}/${task.subtask_stats.total}</span>`
            : '';
        const isExpanded = state.expandedTasks.has(task.id);

        // 父任务复选框是否禁用
        const parentCheckboxDisabled = hasSubtasks && !task.subtask_stats.all_completed && !task.completed;
        
        li.innerHTML = `
            <input type="checkbox" class="task-checkbox" ${task.completed ? 'checked' : ''} ${parentCheckboxDisabled ? 'disabled' : ''}>
            <div class="task-content">
                <div class="task-header">
                    <span class="task-priority ${priorityClass}"></span>
                    <span class="task-title">${escapeHtml(task.title)}</span>
                    ${subtaskCountBadge}
                    ${dueDateHtml}
                </div>
            </div>
            <button class="btn-task-more" data-id="${task.id}" title="更多">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 3C11.175 3 10.5 3.675 10.5 4.5C10.5 5.325 11.175 6 12 6C12.825 6 13.5 5.325 13.5 4.5C13.5 3.675 12.825 3 12 3ZM12 18C11.175 18 10.5 18.675 10.5 19.5C10.5 20.325 11.175 21 12 21C12.825 21 13.5 20.325 13.5 19.5C13.5 18.675 12.825 18 12 18ZM12 10.5C11.175 10.5 10.5 11.175 10.5 12C10.5 12.825 11.175 13.5 12 13.5C12.825 13.5 13.5 12.825 13.5 12C13.5 11.175 12.825 10.5 12 10.5Z"/>
                </svg>
            </button>
        `;
        
        // 事件绑定
        const checkbox = li.querySelector('.task-checkbox');
        if (!checkbox.disabled) {
            checkbox.addEventListener('change', (e) => {
                e.stopPropagation();
                toggleTaskComplete(task.id);
            });
        }
        
        // 点击任务项展开/收起子任务（只有有子任务时才生效）
        if (hasSubtasks) {
            li.addEventListener('click', (e) => {
                // 如果点击的是复选框或更多按钮，不处理
                if (e.target.closest('.task-checkbox') || 
                    e.target.closest('.btn-task-more')) {
                    return;
                }
                toggleTaskExpand(task.id);
            });
        }
        
        // 更多按钮点击事件
        const moreBtn = li.querySelector('.btn-task-more');
        moreBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openEditModal(task.id);
        });
        
        container.appendChild(li);
        
        // 如果展开状态，渲染子任务
        if (isExpanded && hasSubtasks) {
            renderSubtasks(task.id, container);
        }
    });
}

async function toggleTaskExpand(taskId) {
    if (state.expandedTasks.has(taskId)) {
        state.expandedTasks.delete(taskId);
    } else {
        state.expandedTasks.add(taskId);
        // 加载子任务
        if (!state.subtasksCache[taskId]) {
            await loadSubtasks(taskId);
        }
    }
    renderTasks();
}

async function loadSubtasks(parentId) {
    const subtasks = await api.get(`/api/tasks/${parentId}/subtasks`);
    state.subtasksCache[parentId] = subtasks;
    return subtasks;
}

function renderSubtasks(parentId, container) {
    const subtasks = state.subtasksCache[parentId] || [];
    if (subtasks.length === 0) return;
    
    const subtasksContainer = document.createElement('li');
    subtasksContainer.className = 'subtasks-container';
    subtasksContainer.innerHTML = `
        <ul class="subtasks-list-display">
            ${subtasks.map(subtask => `
                <li class="subtask-item ${subtask.completed ? 'completed' : ''}" data-id="${subtask.id}">
                    <input type="checkbox" class="subtask-checkbox" ${subtask.completed ? 'checked' : ''}>
                    <span class="subtask-title">${escapeHtml(subtask.title)}</span>
                    <button class="btn-delete-subtask" data-id="${subtask.id}" data-parent="${parentId}" title="删除">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 10.586l4.95-4.95 1.414 1.414-4.95 4.95 4.95 4.95-1.414 1.414-4.95-4.95-4.95 4.95-1.414-1.414 4.95-4.95-4.95-4.95L7.05 5.636l4.95 4.95z"/>
                        </svg>
                    </button>
                </li>
            `).join('')}
        </ul>
    `;
    
    // 子任务复选框事件
    subtasksContainer.querySelectorAll('.subtask-checkbox').forEach((checkbox, index) => {
        checkbox.addEventListener('change', () => toggleSubtaskComplete(subtasks[index].id, parentId));
    });
    
    // 删除子任务按钮事件
    subtasksContainer.querySelectorAll('.btn-delete-subtask').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            deleteSubtask(btn.dataset.id, parentId);
        });
    });
    
    container.appendChild(subtasksContainer);
}

async function toggleSubtaskComplete(subtaskId, parentId) {
    await api.post(`/api/tasks/${subtaskId}/toggle`);
    await loadSubtasks(parentId);
    await loadTasks(); // 刷新父任务状态
    renderTasks();
}

async function deleteSubtask(subtaskId, parentId) {
    if (!confirm('确定要删除这个子任务吗？')) return;
    await api.delete(`/api/tasks/${subtaskId}`);
    await loadSubtasks(parentId);
    await loadTasks();
    renderTasks();
}

async function createTask(title, priority = 0, dueDate = null) {
    const data = {
        list_id: state.currentListId,
        title,
        priority,
        due_date: dueDate
    };
    
    await api.post('/api/tasks', data);
    await loadTasks();
}

async function createSubtask(parentId, title) {
    const data = {
        parent_id: parentId,
        title,
        list_id: state.currentListId
    };
    
    await api.post('/api/tasks', data);
    await loadSubtasks(parentId);
    await loadTasks();
}

async function toggleTaskComplete(taskId) {
    const result = await api.post(`/api/tasks/${taskId}/toggle`);
    if (result.error) {
        alert(result.error);
    }
    await loadTasks();
}

async function updateTask(taskId, updates) {
    await api.put(`/api/tasks/${taskId}`, updates);
    await loadTasks();
}

async function deleteTask(taskId) {
    if (!confirm('确定要删除这个任务吗？')) return;
    await api.delete(`/api/tasks/${taskId}`);
    await loadTasks();
    closeEditModal();
}

// ========== 新建任务 ==========
let isCreatingTask = false;

function initNewTask() {
    const input = document.getElementById('new-task-input');
    const expandBtn = document.getElementById('btn-expand-task');
    const details = document.getElementById('new-task-details');
    const saveBtn = document.getElementById('btn-save-task');
    const cancelBtn = document.getElementById('btn-cancel-task');
    
    // 展开/收起详情
    expandBtn.addEventListener('click', () => {
        const isExpanded = details.style.display !== 'none';
        details.style.display = isExpanded ? 'none' : 'block';
        expandBtn.classList.toggle('expanded', !isExpanded);
    });
    
    // 回车快速创建
    input.addEventListener('keypress', async (e) => {
        if (e.key === 'Enter') {
            if (isCreatingTask) return;
            const title = input.value.trim();
            if (title) {
                isCreatingTask = true;
                await createTaskWithSubtasks(title, state.newTaskPriority);
                resetNewTaskForm();
                isCreatingTask = false;
            }
        }
    });
    
    // 保存按钮
    saveBtn.addEventListener('click', async () => {
        if (isCreatingTask) return;
        const title = input.value.trim();
        const dueDate = document.getElementById('new-task-due-date').value || null;
        
        if (title) {
            isCreatingTask = true;
            await createTaskWithSubtasks(title, state.newTaskPriority, dueDate);
            resetNewTaskForm();
            isCreatingTask = false;
        }
    });
    
    // 取消按钮
    cancelBtn.addEventListener('click', resetNewTaskForm);
    
    // 优先级选择
    document.querySelectorAll('.priority-selector .priority-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.priority-selector .priority-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.newTaskPriority = parseInt(btn.dataset.priority);
        });
    });
    
    // 初始化新建子任务功能
    initNewSubtasks();
}

// 新建任务时的子任务管理
let newTaskSubtasks = [];

function initNewSubtasks() {
    const addBtn = document.getElementById('btn-add-new-subtask');
    const input = document.getElementById('add-new-subtask-input');
    
    addBtn.addEventListener('click', () => {
        const title = input.value.trim();
        if (title) {
            addNewSubtaskItem(title);
            input.value = '';
        }
    });
    
    input.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            const title = input.value.trim();
            if (title) {
                addNewSubtaskItem(title);
                input.value = '';
            }
        }
    });
}

function addNewSubtaskItem(title) {
    newTaskSubtasks.push({ title, id: Date.now() });
    renderNewSubtasksList();
}

function removeNewSubtaskItem(id) {
    newTaskSubtasks = newTaskSubtasks.filter(s => s.id !== id);
    renderNewSubtasksList();
}

function renderNewSubtasksList() {
    const container = document.getElementById('new-subtasks-list');
    if (newTaskSubtasks.length === 0) {
        container.innerHTML = '';
        return;
    }
    
    container.innerHTML = newTaskSubtasks.map(subtask => `
        <div class="new-subtask-item" data-id="${subtask.id}">
            <span class="new-subtask-title">${escapeHtml(subtask.title)}</span>
            <button class="btn-remove-new-subtask" data-id="${subtask.id}" title="删除">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 10.586l4.95-4.95 1.414 1.414-4.95 4.95 4.95 4.95-1.414 1.414-4.95-4.95-4.95 4.95-1.414-1.414 4.95-4.95-4.95-4.95L7.05 5.636l4.95 4.95z"/>
                </svg>
            </button>
        </div>
    `).join('');
    
    // 绑定删除事件
    container.querySelectorAll('.btn-remove-new-subtask').forEach(btn => {
        btn.addEventListener('click', () => {
            removeNewSubtaskItem(parseInt(btn.dataset.id));
        });
    });
}

async function createTaskWithSubtasks(title, priority = 0, dueDate = null) {
    console.log('createTaskWithSubtasks called, newTaskSubtasks:', newTaskSubtasks);
    
    // 先创建父任务
    const data = {
        list_id: state.currentListId,
        title,
        priority,
        due_date: dueDate
    };
    
    const parentTask = await api.post('/api/tasks', data);
    console.log('Created parent task:', parentTask);
    
    // 如果有子任务，依次创建
    console.log('Checking subtasks:', newTaskSubtasks.length, parentTask, parentTask ? parentTask.id : 'no id');
    if (newTaskSubtasks.length > 0 && parentTask && parentTask.id) {
        console.log('Creating', newTaskSubtasks.length, 'subtasks');
        for (const subtask of newTaskSubtasks) {
            // 子任务只需要 parent_id 和 title，list_id 会从父任务继承
            const subtaskData = {
                parent_id: parentTask.id,
                title: subtask.title
            };
            console.log('Creating subtask:', subtaskData);
            const result = await api.post('/api/tasks', subtaskData);
            console.log('Subtask created:', result);
        }
    } else {
        console.log('No subtasks to create or parent task invalid');
    }
    
    await loadTasks();
}

function resetNewTaskForm() {
    document.getElementById('new-task-input').value = '';
    document.getElementById('new-task-due-date').value = '';
    document.getElementById('new-task-details').style.display = 'none';
    document.getElementById('btn-expand-task').classList.remove('expanded');
    
    // 重置优先级
    document.querySelectorAll('.priority-selector .priority-btn').forEach(b => b.classList.remove('active'));
    document.querySelector('.priority-selector .priority-btn[data-priority="0"]').classList.add('active');
    state.newTaskPriority = 0;
    
    // 清空子任务
    newTaskSubtasks = [];
    renderNewSubtasksList();
}

// ========== 编辑任务模态框 ==========
function openEditModal(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) return;
    
    state.editingTaskId = taskId;
    
    document.getElementById('edit-task-title').value = task.title;
    document.getElementById('edit-task-due-date').value = task.due_date || '';
    
    // 优先级
    document.querySelectorAll('.edit-priority-selector .priority-btn').forEach(btn => {
        btn.classList.toggle('active', parseInt(btn.dataset.priority) === task.priority);
    });

    // 加载并显示子任务
    loadAndRenderSubtasksInModal(taskId);
    
    document.getElementById('edit-modal').style.display = 'flex';
}

async function loadAndRenderSubtasksInModal(taskId) {
    const subtasks = await api.get(`/api/tasks/${taskId}/subtasks`);
    state.subtasksCache[taskId] = subtasks;
    
    const subtasksList = document.getElementById('subtasks-list');
    const subtasksCount = document.getElementById('subtasks-count');
    
    const completedCount = subtasks.filter(s => s.completed).length;
    subtasksCount.textContent = subtasks.length > 0 ? `${completedCount}/${subtasks.length}` : '';
    
    if (subtasks.length === 0) {
        subtasksList.innerHTML = '<div class="subtasks-empty">暂无子任务</div>';
        return;
    }
    
    subtasksList.innerHTML = subtasks.map(subtask => `
        <div class="subtask-edit-item ${subtask.completed ? 'completed' : ''}" data-id="${subtask.id}">
            <input type="checkbox" class="subtask-edit-checkbox" ${subtask.completed ? 'checked' : ''}>
            <input type="text" class="subtask-edit-input" value="${escapeHtml(subtask.title)}" data-id="${subtask.id}">
            <button class="btn-delete-subtask-edit" data-id="${subtask.id}" title="删除">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 10.586l4.95-4.95 1.414 1.414-4.95 4.95 4.95 4.95-1.414 1.414-4.95-4.95-4.95 4.95-1.414-1.414 4.95-4.95-4.95-4.95L7.05 5.636l4.95 4.95z"/>
                </svg>
            </button>
        </div>
    `).join('');
    
    // 子任务复选框事件
    subtasksList.querySelectorAll('.subtask-edit-checkbox').forEach((checkbox, index) => {
        checkbox.addEventListener('change', async () => {
            await api.post(`/api/tasks/${subtasks[index].id}/toggle`);
            await loadAndRenderSubtasksInModal(taskId);
            await loadTasks();
        });
    });
    
    // 子任务标题编辑事件
    subtasksList.querySelectorAll('.subtask-edit-input').forEach(input => {
        input.addEventListener('blur', async () => {
            const subtaskId = input.dataset.id;
            const newTitle = input.value.trim();
            if (newTitle) {
                await api.put(`/api/tasks/${subtaskId}`, { title: newTitle });
                await loadTasks();
            }
        });
        input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                input.blur();
            }
        });
    });
    
    // 删除子任务按钮事件
    subtasksList.querySelectorAll('.btn-delete-subtask-edit').forEach(btn => {
        btn.addEventListener('click', async () => {
            if (!confirm('确定要删除这个子任务吗？')) return;
            await api.delete(`/api/tasks/${btn.dataset.id}`);
            await loadAndRenderSubtasksInModal(taskId);
            await loadTasks();
        });
    });
}

function closeEditModal() {
    document.getElementById('edit-modal').style.display = 'none';
    state.editingTaskId = null;
}

let isSavingEdit = false;
let isAddingSubtask = false;

function initEditModal() {
    // 关闭按钮
    document.getElementById('btn-close-modal').addEventListener('click', closeEditModal);
    document.getElementById('btn-cancel-edit').addEventListener('click', closeEditModal);
    document.querySelector('#edit-modal .modal-overlay').addEventListener('click', closeEditModal);
    
    // 优先级选择
    document.querySelectorAll('.edit-priority-selector .priority-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.edit-priority-selector .priority-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
        });
    });
    
    // 保存
    document.getElementById('btn-save-edit').addEventListener('click', async () => {
        if (isSavingEdit) return;
        
        const priorityBtn = document.querySelector('.edit-priority-selector .priority-btn.active');
        const updates = {
            title: document.getElementById('edit-task-title').value.trim(),
            priority: parseInt(priorityBtn.dataset.priority),
            due_date: document.getElementById('edit-task-due-date').value || null
        };

        isSavingEdit = true;
        try {
            await updateTask(state.editingTaskId, updates);
            closeEditModal();
        } finally {
            isSavingEdit = false;
        }
    });
    
    // 删除
    document.getElementById('btn-delete-task').addEventListener('click', () => {
        deleteTask(state.editingTaskId);
    });
    
    // 添加子任务
    const addSubtaskInput = document.getElementById('add-subtask-input');
    const addSubtaskBtn = document.getElementById('btn-add-subtask');
    
    addSubtaskBtn.addEventListener('click', async () => {
        if (isAddingSubtask) return;
        
        const title = addSubtaskInput.value.trim();
        if (title && state.editingTaskId) {
            isAddingSubtask = true;
            try {
                await createSubtask(state.editingTaskId, title);
                addSubtaskInput.value = '';
                await loadAndRenderSubtasksInModal(state.editingTaskId);
            } finally {
                isAddingSubtask = false;
            }
        }
    });
    
    addSubtaskInput.addEventListener('keypress', async (e) => {
        if (e.key === 'Enter') {
            if (isAddingSubtask) return;
            
            const title = addSubtaskInput.value.trim();
            if (title && state.editingTaskId) {
                isAddingSubtask = true;
                try {
                    await createSubtask(state.editingTaskId, title);
                    addSubtaskInput.value = '';
                    await loadAndRenderSubtasksInModal(state.editingTaskId);
                } finally {
                    isAddingSubtask = false;
                }
            }
        }
    });
}

// ========== 列表管理 ==========
let contextMenuListId = null;
let isSavingList = false;

function initListModal() {
    const modal = document.getElementById('list-modal');
    
    // 打开新建
    document.getElementById('btn-add-list').addEventListener('click', () => {
        openListModal();
    });
    
    // 关闭
    document.getElementById('btn-close-list-modal').addEventListener('click', closeListModal);
    document.getElementById('btn-cancel-list').addEventListener('click', closeListModal);
    document.querySelector('#list-modal .modal-overlay').addEventListener('click', closeListModal);
    
    // 保存（创建或编辑）
    document.getElementById('btn-save-list').addEventListener('click', async () => {
        if (isSavingList) return;
        
        const name = document.getElementById('new-list-name').value.trim();
        const tag = document.getElementById('list-tag').value.trim();
        const editId = document.getElementById('edit-list-id').value;
        
        if (!name) return;
        
        isSavingList = true;
        try {
            if (editId) {
                // 编辑模式
                await updateList(parseInt(editId), name, tag);
            } else {
                // 新建模式
                await createList(name, tag);
            }
            
            closeListModal();
            resetListForm();
        } finally {
            isSavingList = false;
        }
    });
    
    // 删除列表
    document.getElementById('btn-delete-list').addEventListener('click', async () => {
        const editId = document.getElementById('edit-list-id').value;
        if (editId) {
            await deleteList(parseInt(editId));
            closeListModal();
            resetListForm();
        }
    });
    
    // 回车保存
    document.getElementById('new-list-name').addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            document.getElementById('btn-save-list').click();
        }
    });
    
    // 初始化标签下拉
    initTagDropdown();
    
    // 初始化右键菜单
    initContextMenu();
}

function openListModal(listId = null) {
    const modal = document.getElementById('list-modal');
    const titleEl = document.getElementById('list-modal-title');
    const saveBtn = document.getElementById('btn-save-list');
    const deleteBtn = document.getElementById('btn-delete-list');
    const editIdInput = document.getElementById('edit-list-id');
    
    if (listId) {
        // 编辑模式
        const list = state.lists.find(l => l.id === listId);
        if (!list) return;
        
        titleEl.textContent = '编辑项目';
        saveBtn.textContent = '保存';
        deleteBtn.style.display = 'block';
        editIdInput.value = listId;
        
        document.getElementById('new-list-name').value = list.name;
        document.getElementById('list-tag').value = list.tag || '';
    } else {
        // 新建模式
        titleEl.textContent = '新建项目';
        saveBtn.textContent = '创建';
        deleteBtn.style.display = 'none';
        editIdInput.value = '';
        resetListForm();
    }
    
    modal.style.display = 'flex';
    document.getElementById('new-list-name').focus();
}

function closeListModal() {
    document.getElementById('list-modal').style.display = 'none';
}

function resetListForm() {
    document.getElementById('new-list-name').value = '';
    document.getElementById('edit-list-id').value = '';
    document.getElementById('list-tag').value = '';
}

// ========== 标签下拉选择 ==========
function initTagDropdown() {
    const btnDropdown = document.getElementById('btn-tag-dropdown');
    const dropdownList = document.getElementById('tag-dropdown-list');
    const tagInput = document.getElementById('list-tag');
    
    // 点击下拉按钮
    btnDropdown.addEventListener('click', (e) => {
        e.stopPropagation();
        const isVisible = dropdownList.style.display !== 'none';
        if (isVisible) {
            hideTagDropdown();
        } else {
            showTagDropdown();
        }
    });
    
    // 点击其他地方关闭
    document.addEventListener('click', (e) => {
        if (!dropdownList.contains(e.target) && e.target !== btnDropdown) {
            hideTagDropdown();
        }
    });
    
    // 输入时隐藏下拉
    tagInput.addEventListener('input', hideTagDropdown);
}

function showTagDropdown() {
    const dropdownList = document.getElementById('tag-dropdown-list');
    const btnDropdown = document.getElementById('btn-tag-dropdown');
    
    // 添加 active 类以触发动画
    btnDropdown.classList.add('active');
    
    // 收集所有唯一的标签
    const tags = new Set();
    state.lists.forEach(list => {
        if (list.tag) {
            tags.add(list.tag);
        }
    });
    
    // 渲染标签列表
    dropdownList.innerHTML = '';
    if (tags.size === 0) {
        dropdownList.innerHTML = '<div class="tag-dropdown-empty">暂无标签</div>';
    } else {
        Array.from(tags).sort().forEach(tag => {
            const div = document.createElement('div');
            div.className = 'tag-dropdown-item';
            div.textContent = tag;
            div.addEventListener('click', () => {
                document.getElementById('list-tag').value = tag;
                hideTagDropdown();
            });
            dropdownList.appendChild(div);
        });
    }
    
    // 定位下拉菜单（相对于输入框，紧贴）
    const tagInput = document.getElementById('list-tag');
    const inputRect = tagInput.getBoundingClientRect();
    dropdownList.style.display = 'block';
    dropdownList.style.left = `${inputRect.left}px`;
    dropdownList.style.top = `${inputRect.bottom}px`;
    dropdownList.style.width = `${inputRect.width}px`;
}

function hideTagDropdown() {
    document.getElementById('tag-dropdown-list').style.display = 'none';
    document.getElementById('btn-tag-dropdown').classList.remove('active');
}

async function updateList(listId, name, tag) {
    await api.put(`/api/lists/${listId}`, { name, tag });
    await loadLists();
}

// ========== 右键菜单 ==========
function initContextMenu() {
    const contextMenu = document.getElementById('list-context-menu');
    
    // 编辑
    document.getElementById('context-edit-list').addEventListener('click', () => {
        if (contextMenuListId) {
            openListModal(contextMenuListId);
        }
        hideContextMenu();
    });
    
    // 清除已完成
    document.getElementById('context-clear-completed').addEventListener('click', async () => {
        if (contextMenuListId) {
            await clearCompletedTasks(contextMenuListId);
        }
        hideContextMenu();
    });
    
    // 删除
    document.getElementById('context-delete-list').addEventListener('click', () => {
        if (contextMenuListId) {
            deleteList(contextMenuListId);
        }
        hideContextMenu();
    });
    
    // 点击其他地方关闭菜单
    document.addEventListener('click', (e) => {
        if (!contextMenu.contains(e.target)) {
            hideContextMenu();
        }
    });
}

function showContextMenu(e, listId) {
    e.preventDefault();
    e.stopPropagation();

    contextMenuListId = listId;
    const contextMenu = document.getElementById('list-context-menu');
    const editItem = document.getElementById('context-edit-list');
    const deleteItem = document.getElementById('context-delete-list');

    // "今日"列表（id=1）只显示"清除已完成"
    const isTodayList = listId === 1;
    editItem.style.display = isTodayList ? 'none' : 'flex';
    deleteItem.style.display = isTodayList ? 'none' : 'flex';

    // 定位菜单
    contextMenu.style.display = 'block';
    contextMenu.style.left = `${e.pageX}px`;
    contextMenu.style.top = `${e.pageY}px`;

    // 检查是否超出视口
    const rect = contextMenu.getBoundingClientRect();
    if (rect.right > window.innerWidth) {
        contextMenu.style.left = `${e.pageX - rect.width}px`;
    }
    if (rect.bottom > window.innerHeight) {
        contextMenu.style.top = `${e.pageY - rect.height}px`;
    }
}

function hideContextMenu() {
    document.getElementById('list-context-menu').style.display = 'none';
    contextMenuListId = null;
}

// ========== 标签筛选功能 ==========
function initTagFilter() {
    const btnFilter = document.getElementById('btn-filter-tag');
    const dropdown = document.getElementById('tag-filter-dropdown');

    // 打开/关闭筛选下拉菜单
    btnFilter.addEventListener('click', (e) => {
        e.stopPropagation();
        const isVisible = dropdown.style.display !== 'none';
        if (isVisible) {
            hideTagFilter();
        } else {
            showTagFilter(e);
        }
    });

    // 点击其他地方关闭
    document.addEventListener('click', (e) => {
        if (!dropdown.contains(e.target) && e.target !== btnFilter) {
            hideTagFilter();
        }
    });
}

function showTagFilter(e) {
    const dropdown = document.getElementById('tag-filter-dropdown');
    const listContainer = document.getElementById('tag-filter-list');

    // 收集所有唯一的标签
    const tags = new Map();
    tags.set(null, { name: '全部', count: state.lists.length });

    state.lists.forEach(list => {
        if (list.tag) {
            const current = tags.get(list.tag) || { name: list.tag, count: 0 };
            current.count++;
            tags.set(list.tag, current);
        }
    });

    // 渲染标签列表
    listContainer.innerHTML = '';
    tags.forEach((tagInfo, tagValue) => {
        const div = document.createElement('div');
        div.className = `tag-filter-item ${state.selectedTag === tagValue ? 'active' : ''}`;
        div.innerHTML = `
            <span>${escapeHtml(tagInfo.name)}</span>
            <span class="tag-filter-count">${tagInfo.count}</span>
        `;
        div.addEventListener('click', () => selectTag(tagValue));
        listContainer.appendChild(div);
    });

    // 根据点击位置定位下拉菜单（像右键菜单一样）
    dropdown.style.display = 'block';
    dropdown.style.position = 'fixed';
    dropdown.style.left = `${e.pageX}px`;
    dropdown.style.top = `${e.pageY}px`;

    // 检查是否超出视口
    const rect = dropdown.getBoundingClientRect();
    if (rect.right > window.innerWidth) {
        dropdown.style.left = `${e.pageX - rect.width}px`;
    }
    if (rect.bottom > window.innerHeight) {
        dropdown.style.top = `${e.pageY - rect.height}px`;
    }
}

function hideTagFilter() {
    document.getElementById('tag-filter-dropdown').style.display = 'none';
}

function selectTag(tag) {
    state.selectedTag = tag;
    renderLists();
    hideTagFilter();
    
    // 更新按钮状态
    const btnFilter = document.getElementById('btn-filter-tag');
    if (tag) {
        btnFilter.style.color = 'var(--accent-color)';
    } else {
        btnFilter.style.color = '';
    }
}

// ========== 筛选功能 ==========
function initFilters() {
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.filter = btn.dataset.filter;
            loadTasks();
        });
    });
}

// ========== 主题切换 ==========
function initTheme() {
    // 检测系统主题偏好
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    
    function applyTheme(e) {
        const theme = e.matches ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', theme);
    }
    
    // 初始应用
    applyTheme(mediaQuery);
    
    // 监听系统主题变化
    mediaQuery.addEventListener('change', applyTheme);
}

function updateFilterCounts(all, pending, completed) {
    document.getElementById('count-all').textContent = all;
    document.getElementById('count-pending').textContent = pending;
    document.getElementById('count-completed').textContent = completed;
}

// ========== 工具函数 ==========
function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function getPriorityClass(priority) {
    const classes = ['priority-none', 'priority-low', 'priority-medium', 'priority-high'];
    return classes[priority] || 'priority-none';
}

function formatDueDate(dateStr) {
    if (!dateStr) return '';
    
    const date = new Date(dateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const due = new Date(date);
    due.setHours(0, 0, 0, 0);
    
    const diffDays = Math.floor((due - today) / (1000 * 60 * 60 * 24));
    
    let text = '';
    let className = '';
    
    if (diffDays < 0) {
        text = `过期 ${Math.abs(diffDays)} 天`;
        className = 'overdue';
    } else if (diffDays === 0) {
        text = '今天';
        className = 'today';
    } else if (diffDays === 1) {
        text = '明天';
    } else {
        text = dateStr;
    }
    
    const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" style="width:14px;height:14px;margin-right:4px;"><path d="M7 3V1H9V3H15V1H17V3H21C21.5523 3 22 3.44772 22 4V9H20V5H17V7H15V5H9V7H7V5H4V19H10V21H3C2.44772 21 2 20.5523 2 20V4C2 3.44772 2.44772 3 3 3H7ZM17 12C14.7909 12 13 13.7909 13 16C13 18.2091 14.7909 20 17 20C19.2091 20 21 18.2091 21 16C21 13.7909 19.2091 12 17 12ZM11 16C11 12.6863 13.6863 10 17 10C20.3137 10 23 12.6863 23 16C23 19.3137 20.3137 22 17 22C13.6863 22 11 19.3137 11 16ZM16 13V16.4142L18.2929 18.7071L19.7071 17.2929L18 15.5858V13H16Z"/></svg>`;
    return `<span class="task-due-date ${className}">${iconSvg}${text}</span>`;
}

// ========== Toast 提示 ==========
function showToast(message, duration = 2000) {
    // 移除已有的 toast
    const existingToast = document.querySelector('.toast');
    if (existingToast) {
        existingToast.remove();
    }

    // 创建新的 toast
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    document.body.appendChild(toast);

    // 触发显示动画
    requestAnimationFrame(() => {
        toast.classList.add('show');
    });

    // 自动隐藏
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, duration);
}

// ========== 设置页 ==========
let settingsData = {
    auth_enabled: false,
    timezone: 'Asia/Shanghai'
};

async function loadSettings() {
    try {
        const data = await api.get('/api/settings');
        if (data && !data.error) {
            settingsData = data;
        }
    } catch (error) {
        console.error('加载设置失败:', error);
    }
}

function initSettings() {
    const btnSettings = document.getElementById('btn-settings');
    const mainContent = document.getElementById('main-content');

    btnSettings.addEventListener('click', async () => {
        if (state.isSettingsView) {
            // 如果已经在设置页，则返回任务视图
            showTasksView();
            btnSettings.classList.remove('active');
        } else {
            // 加载设置
            await loadSettings();

            // 切换到设置页
            renderSettingsPage();
            state.isSettingsView = true;
            btnSettings.classList.add('active');
        }
    });
}

function renderSettingsPage() {
    const mainContent = document.getElementById('main-content');

    mainContent.innerHTML = `
        <header class="toolbar">
            <div class="toolbar-left">
                <h2 class="current-list-name">设置</h2>
            </div>
        </header>
        <div class="settings-page">
            <div class="settings-content">
                <!-- 认证设置 -->
                <div class="settings-section">
                    <h3 class="settings-section-title">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                            <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                        </svg>
                        认证功能
                    </h3>

                    <div class="settings-item">
                        <div class="settings-item-info">
                            <span class="settings-item-label">启用密码认证</span>
                            <span class="settings-item-desc">开启后需要输入密码才能访问应用</span>
                        </div>
                        <label class="toggle-switch">
                            <input type="checkbox" id="auth-toggle" ${settingsData.auth_enabled ? 'checked' : ''}>
                            <span class="toggle-slider"></span>
                        </label>
                    </div>

                    <div class="settings-item" id="set-password-item" style="display: ${!settingsData.auth_enabled ? 'none' : 'flex'}">
                        <div class="settings-item-info">
                            <span class="settings-item-label">设置新密码</span>
                            <span class="settings-item-desc">修改访问密码</span>
                        </div>
                        <button class="btn-secondary" id="btn-change-password">修改密码</button>
                    </div>
                </div>

                <!-- 时区设置 -->
                <div class="settings-section">
                    <h3 class="settings-section-title">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="12" cy="12" r="10"/>
                            <polyline points="12 6 12 12 16 14"/>
                        </svg>
                        时区设置
                    </h3>

                    <div class="settings-item">
                        <div class="settings-item-info">
                            <span class="settings-item-label">时区</span>
                            <span class="settings-item-desc">选择您所在的时区</span>
                        </div>
                        <select class="settings-select" id="timezone-select">
                            <option value="Asia/Shanghai" ${settingsData.timezone === 'Asia/Shanghai' ? 'selected' : ''}>北京时间 (Asia/Shanghai)</option>
                            <option value="Asia/Hong_Kong" ${settingsData.timezone === 'Asia/Hong_Kong' ? 'selected' : ''}>香港时间 (Asia/Hong_Kong)</option>
                            <option value="Asia/Taipei" ${settingsData.timezone === 'Asia/Taipei' ? 'selected' : ''}>台北时间 (Asia/Taipei)</option>
                            <option value="Asia/Tokyo" ${settingsData.timezone === 'Asia/Tokyo' ? 'selected' : ''}>东京时间 (Asia/Tokyo)</option>
                            <option value="Asia/Seoul" ${settingsData.timezone === 'Asia/Seoul' ? 'selected' : ''}>首尔时间 (Asia/Seoul)</option>
                            <option value="Asia/Singapore" ${settingsData.timezone === 'Asia/Singapore' ? 'selected' : ''}>新加坡时间 (Asia/Singapore)</option>
                            <option value="America/New_York" ${settingsData.timezone === 'America/New_York' ? 'selected' : ''}>纽约时间 (America/New_York)</option>
                            <option value="America/Los_Angeles" ${settingsData.timezone === 'America/Los_Angeles' ? 'selected' : ''}>洛杉矶时间 (America/Los_Angeles)</option>
                            <option value="Europe/London" ${settingsData.timezone === 'Europe/London' ? 'selected' : ''}>伦敦时间 (Europe/London)</option>
                            <option value="Europe/Paris" ${settingsData.timezone === 'Europe/Paris' ? 'selected' : ''}>巴黎时间 (Europe/Paris)</option>
                            <option value="Australia/Sydney" ${settingsData.timezone === 'Australia/Sydney' ? 'selected' : ''}>悉尼时间 (Australia/Sydney)</option>
                            <option value="UTC" ${settingsData.timezone === 'UTC' ? 'selected' : ''}>UTC</option>
                        </select>
                    </div>
                </div>

                <!-- 退出登录 -->
                <div class="settings-section">
                    <h3 class="settings-section-title">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                            <polyline points="16 17 21 12 16 7"/>
                            <line x1="21" y1="12" x2="9" y2="12"/>
                        </svg>
                        账户
                    </h3>

                    <div class="settings-item">
                        <div class="settings-item-info">
                            <span class="settings-item-label">退出登录</span>
                            <span class="settings-item-desc">清除登录状态</span>
                        </div>
                        <button class="btn-danger" id="btn-logout">退出</button>
                    </div>
                </div>
            </div>
        </div>

        <!-- 密码设置模态框 -->
        <div class="modal" id="password-modal" style="display: none;">
            <div class="modal-overlay"></div>
            <div class="modal-content modal-small">
                <div class="modal-header">
                    <h3 id="password-modal-title">设置密码</h3>
                    <button class="btn-close" id="btn-close-password-modal">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M18 6L6 18M6 6l12 12"/>
                        </svg>
                    </button>
                </div>
                <div class="modal-body">
                    <div class="form-group">
                        <label for="password-input">密码</label>
                        <input type="password" id="password-input" class="edit-task-title" placeholder="请输入密码" autocomplete="new-password">
                    </div>
                    <div class="form-group" id="confirm-password-group" style="margin-top: 16px;">
                        <label for="confirm-password-input">确认密码</label>
                        <input type="password" id="confirm-password-input" class="edit-task-title" placeholder="请再次输入密码" autocomplete="new-password">
                    </div>
                    <div class="error-message" id="password-error" style="color: var(--danger-color); font-size: 14px; margin-top: 12px;"></div>
                </div>
                <div class="modal-footer">
                    <div class="modal-actions">
                        <button class="btn-secondary" id="btn-cancel-password">取消</button>
                        <button class="btn-primary" id="btn-save-password">确认</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    // 绑定事件
    initSettingsEvents();
}

function initSettingsEvents() {
    // 认证开关
    const authToggle = document.getElementById('auth-toggle');
    const setPasswordItem = document.getElementById('set-password-item');

    // 密码模态框相关元素
    const passwordModal = document.getElementById('password-modal');
    const passwordInput = document.getElementById('password-input');
    const confirmPasswordInput = document.getElementById('confirm-password-input');
    const confirmPasswordGroup = document.getElementById('confirm-password-group');
    const passwordError = document.getElementById('password-error');
    const passwordModalTitle = document.getElementById('password-modal-title');

    let passwordModalMode = 'setup'; // 'setup' 或 'change'

    // 打开密码模态框
    function openPasswordModal(mode) {
        passwordModalMode = mode;
        passwordModalTitle.textContent = mode === 'setup' ? '设置密码' : '修改密码';
        // 设置密码和修改密码都显示确认密码
        confirmPasswordGroup.style.display = 'block';
        passwordInput.value = '';
        confirmPasswordInput.value = '';
        passwordError.textContent = '';
        passwordModal.style.display = 'flex';
        passwordInput.focus();
    }

    // 关闭密码模态框
    function closePasswordModal() {
        passwordModal.style.display = 'none';
    }

    // 保存密码
    async function savePassword() {
        const password = passwordInput.value.trim();
        const confirmPassword = confirmPasswordInput.value.trim();

        // 无论是设置密码还是修改密码，都需要确认密码
        if (password !== confirmPassword) {
            passwordError.textContent = '两次输入的密码不一致';
            return;
        }

        if (passwordModalMode === 'setup') {
            // 首次设置密码并开启认证
            const result = await api.put('/api/settings', {
                auth_enabled: true,
                new_password: password
            });

            if (result.error) {
                passwordError.textContent = result.error;
                return;
            }

            setPasswordItem.style.display = 'flex';
            closePasswordModal();
            showToast('认证已开启，密码设置成功');
        } else {
            // 修改密码
            const result = await api.put('/api/auth/password', { new_password: password });
            if (result.success) {
                closePasswordModal();
                showToast('密码修改成功');
            } else {
                passwordError.textContent = result.error || '修改失败';
            }
        }
    }

    // 绑定模态框事件
    document.getElementById('btn-close-password-modal').addEventListener('click', () => {
        if (passwordModalMode === 'setup') {
            authToggle.checked = false;
        }
        closePasswordModal();
    });

    document.getElementById('btn-cancel-password').addEventListener('click', () => {
        if (passwordModalMode === 'setup') {
            authToggle.checked = false;
        }
        closePasswordModal();
    });

    document.getElementById('btn-save-password').addEventListener('click', savePassword);

    // 点击遮罩关闭
    passwordModal.querySelector('.modal-overlay').addEventListener('click', () => {
        if (passwordModalMode === 'setup') {
            authToggle.checked = false;
        }
        closePasswordModal();
    });

    // 回车保存
    passwordInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            if (passwordModalMode === 'setup') {
                confirmPasswordInput.focus();
            } else {
                savePassword();
            }
        }
    });

    confirmPasswordInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            savePassword();
        }
    });

    authToggle.addEventListener('change', async () => {
        const enabled = authToggle.checked;

        // 如果开启认证但没有密码，需要设置密码
        if (enabled) {
            openPasswordModal('setup');
        } else {
            // 关闭认证
            const result = await api.put('/api/settings', { auth_enabled: false });
            if (result.success) {
                setPasswordItem.style.display = 'none';
                showToast('认证已关闭');
            }
        }
    });

    // 修改密码
    document.getElementById('btn-change-password').addEventListener('click', () => {
        openPasswordModal('change');
    });

    // 时区选择
    document.getElementById('timezone-select').addEventListener('change', async (e) => {
        const timezone = e.target.value;
        const result = await api.put('/api/settings', { timezone });
        if (result.success) {
            settingsData.timezone = timezone;
        }
    });

    // 退出登录
    document.getElementById('btn-logout').addEventListener('click', () => {
        localStorage.removeItem('xdone_token');
        window.location.href = '/login';
    });
}

function showTasksView() {
    if (!state.isSettingsView) return;
    
    const mainContent = document.getElementById('main-content');
    // 恢复任务视图
    mainContent.innerHTML = `
        <!-- 顶部工具栏 -->
        <header class="toolbar" id="toolbar">
            <div class="toolbar-left">
                <h2 class="current-list-name" id="current-list-name">全部任务</h2>
            </div>
            <div class="toolbar-right">
                <div class="filter-group">
                    <button class="filter-btn active" data-filter="all">全部 <span class="filter-count" id="count-all">0</span></button>
                    <button class="filter-btn" data-filter="pending">未完成 <span class="filter-count" id="count-pending">0</span></button>
                    <button class="filter-btn" data-filter="completed">已完成 <span class="filter-count" id="count-completed">0</span></button>
                </div>
            </div>
        </header>

        <!-- 新建任务输入框 -->
        <div class="new-task-section" id="new-task-section">
            <div class="new-task-input-wrapper">
                <input type="checkbox" class="new-task-checkbox" disabled>
                <input type="text" class="new-task-input" id="new-task-input" placeholder="添加新任务..." autocomplete="off">
                <button class="btn-expand" id="btn-expand-task" title="展开详情">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M6 9l6 6 6-6"/>
                    </svg>
                </button>
            </div>
            
            <!-- 展开的任务详情 -->
            <div class="new-task-details" id="new-task-details" style="display: none;">
                <!-- 子任务输入区域 -->
                <div class="new-subtasks-section" id="new-subtasks-section">
                    <div class="new-subtasks-header">
                        <label>子任务:</label>
                    </div>
                    <div class="new-subtasks-list" id="new-subtasks-list"></div>
                    <div class="add-new-subtask-wrapper">
                        <input type="text" class="add-new-subtask-input" id="add-new-subtask-input" placeholder="添加子任务..." autocomplete="off">
                        <button class="btn-add-new-subtask" id="btn-add-new-subtask">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
                                <path d="M11 11V5H13V11H19V13H13V19H11V13H5V11H11Z"/>
                            </svg>
                        </button>
                    </div>
                </div>
                
                <div class="task-options">
                    <div class="priority-selector">
                        <label>优先级:</label>
                        <button class="priority-btn" data-priority="3" title="高">
                            <span class="priority-dot priority-high"></span>
                        </button>
                        <button class="priority-btn" data-priority="2" title="中">
                            <span class="priority-dot priority-medium"></span>
                        </button>
                        <button class="priority-btn" data-priority="1" title="低">
                            <span class="priority-dot priority-low"></span>
                        </button>
                        <button class="priority-btn active" data-priority="0" title="无">
                            <span class="priority-dot priority-none"></span>
                        </button>
                    </div>
                    <div class="due-date-selector">
                        <label>截止日期:</label>
                        <input type="date" id="new-task-due-date">
                    </div>
                </div>
                
                <div class="task-actions">
                    <button class="btn-secondary" id="btn-cancel-task">取消</button>
                    <button class="btn-primary" id="btn-save-task">保存</button>
                </div>
            </div>
        </div>

        <!-- 任务列表容器 -->
        <div class="tasks-container" id="tasks-container">
            <ul class="tasks-list" id="tasks-list"></ul>

            <!-- 空状态 -->
            <div class="empty-state" id="empty-state" style="display: none;">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M9 11l3 3L22 4"/>
                    <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/>
                </svg>
                <p>没有任务</p>
                <span>添加一个新任务开始吧</span>
            </div>
        </div>
    `;
    
    // 重新初始化事件监听
    initNewTask();
    initFilters();
    
    state.isSettingsView = false;
    
    // 移除设置按钮的高亮状态
    const btnSettings = document.getElementById('btn-settings');
    if (btnSettings) {
        btnSettings.classList.remove('active');
    }
    
    // 刷新任务列表
    if (state.currentListId) {
        loadTasks();
        updateCurrentListName();
    }
}

// ========== 初始化 ==========
document.addEventListener('DOMContentLoaded', async () => {
    // 先检查认证状态
    try {
        const response = await fetch('/api/auth/status');
        const data = await response.json();
        
        // 如果认证已开启，检查是否有 token
        if (data.auth_enabled) {
            const token = localStorage.getItem('xdone_token');
            if (!token) {
                // 没有 token，跳转到登录页
                window.location.href = '/login';
                return;
            }
        }
    } catch (error) {
        console.error('检查认证状态失败:', error);
    }
    
    initTheme();
    initNewTask();
    initEditModal();
    initListModal();
    initFilters();
    initTagFilter();
    initSettings();

    await loadLists();

    // 默认选中第一个列表
    if (state.lists.length > 0 && !state.currentListId) {
        selectList(state.lists[0].id);
    }
});
