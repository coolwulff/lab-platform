// 管理页面逻辑
let currentUploadId = null;
let uploadedFiles = [];
let adminCurrentFilter = '预备年级'; // 默认显示预备年级

function showLoggedIn(username) {
    document.getElementById('loginOverlay').style.display = 'none';
    document.getElementById('adminContainer').style.display = 'block';
    document.getElementById('currentAdmin').textContent = `当前管理员：${username}`;
    document.getElementById('loginForm').reset();
    document.getElementById('loginMessage').textContent = '';
}

function showLoggedOut(message = '') {
    document.getElementById('loginOverlay').style.display = 'flex';
    document.getElementById('adminContainer').style.display = 'none';
    document.getElementById('currentAdmin').textContent = '';
    document.querySelectorAll('.modal').forEach(modal => {
        modal.style.display = 'none';
    });
    const loginMessage = document.getElementById('loginMessage');
    loginMessage.textContent = message;
    loginMessage.className = 'message error';
}

// 由服务器确认会话，浏览器中的标记不再作为登录依据。
async function checkLogin() {
    try {
        const response = await fetch('/api/session', { cache: 'no-store' });
        const data = await response.json();
        if (response.ok && data.success) {
            showLoggedIn(data.username);
            return true;
        }
        showLoggedOut(response.status === 401 ? '' : '无法确认登录状态，请重新登录');
    } catch (error) {
        showLoggedOut('无法连接服务器，请稍后重试');
    }
    return false;
}

async function adminFetch(url, options) {
    const response = await fetch(url, options);
    if (response.status === 401) {
        showLoggedOut('登录已失效，请重新登录');
    }
    return response;
}

async function loadAdmins() {
    const list = document.getElementById('adminsList');
    list.textContent = '加载中...';
    try {
        const response = await adminFetch('/api/admins', { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok || !data.success) {
            list.textContent = data.message || '获取管理员列表失败，请刷新重试';
            return;
        }

        const table = document.createElement('table');
        table.className = 'admins-table';
        const header = table.createTHead().insertRow();
        for (const label of ['用户名', '操作']) {
            const cell = document.createElement('th');
            cell.scope = 'col';
            cell.textContent = label;
            header.appendChild(cell);
        }
        const body = table.createTBody();
        for (const admin of data.admins) {
            const row = body.insertRow();
            const isCurrentAdmin = admin.username === data.username;
            row.insertCell().textContent = admin.username + (isCurrentAdmin ? '（当前登录）' : '');
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn-danger';
            button.textContent = '删除';
            button.disabled = isCurrentAdmin || data.admins.length <= 1;
            if (isCurrentAdmin) button.title = '不能删除当前登录账号';
            else if (data.admins.length <= 1) button.title = '至少保留一个管理员';
            button.addEventListener('click', () => deleteAdmin(admin.username, button));
            row.insertCell().appendChild(button);
        }
        list.replaceChildren(table);
    } catch (error) {
        list.textContent = '获取管理员列表失败，请刷新重试';
    }
}

async function deleteAdmin(username, button) {
    if (!confirm(`确定要删除管理员“${username}”吗？该账号将无法再登录，已有登录会话也会失效。`)) {
        return;
    }

    button.disabled = true;
    showStatus('manageAdminsStatus', '正在删除管理员...', '');
    try {
        // 使用JSON正文传递用户名，支持用户名中的斜杠等特殊字符。
        const response = await adminFetch('/api/admins', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username })
        });
        const data = await response.json();
        showStatus('manageAdminsStatus', data.message || '删除失败，请重试', data.success ? 'success' : 'error');
        if (response.ok || response.status === 404) await loadAdmins();
    } catch (error) {
        showStatus('manageAdminsStatus', '删除管理员失败，请重试', 'error');
    } finally {
        button.disabled = false;
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    const loginForm = document.getElementById('loginForm');
    const loginMessage = document.getElementById('loginMessage');

    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('adminUsername').value.trim();
        const password = document.getElementById('adminPassword').value;
        const submitButton = loginForm.querySelector('button[type="submit"]');
        submitButton.disabled = true;
        loginMessage.textContent = '';

        try {
            const response = await fetch('/api/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            const data = await response.json();

            if (data.success) {
                showLoggedIn(data.username);
                loadSubsites();
            } else {
                loginMessage.textContent = data.message || '用户名或密码错误';
                loginMessage.className = 'message error';
                document.getElementById('adminPassword').value = '';
            }
        } catch (error) {
            loginMessage.textContent = '登录失败，请重试';
            loginMessage.className = 'message error';
        } finally {
            submitButton.disabled = false;
        }
    });

    // 所有控件只绑定一次，登录后即可直接使用。
    const filterButtons = document.querySelectorAll('.subsites-list-section .filter-btn');
    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            filterButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            adminCurrentFilter = btn.getAttribute('data-grade');
            loadSubsites();
        });
    });
    
    const fileInput = document.getElementById('fileInput');
    const uploadBtn = document.getElementById('uploadBtn');
    const subsiteForm = document.getElementById('subsiteForm');
    const changePasswordBtn = document.getElementById('changePasswordBtn');
    const passwordModal = document.getElementById('passwordModal');
    const editSubsiteModal = document.getElementById('editSubsiteModal');
    const editSubsiteForm = document.getElementById('editSubsiteForm');
    const closeModal = document.querySelectorAll('.close');
    const changePasswordForm = document.getElementById('changePasswordForm');
    const addAdminModal = document.getElementById('addAdminModal');
    const addAdminForm = document.getElementById('addAdminForm');
    const manageAdminsModal = document.getElementById('manageAdminsModal');

    const siteSettingsModal = document.getElementById('siteSettingsModal');
    const siteSettingsForm = document.getElementById('siteSettingsForm');
    const siteTitleInput = document.getElementById('siteTitle');
    const saveSiteTitleBtn = document.getElementById('saveSiteTitleBtn');
    const siteSettingsBtn = document.getElementById('siteSettingsBtn');
    let titleLoadVersion = 0;

    const closeSiteSettings = () => {
        titleLoadVersion++;
        siteSettingsModal.style.display = 'none';
        siteSettingsBtn.focus();
    };

    siteSettingsBtn.addEventListener('click', async () => {
        const version = ++titleLoadVersion;
        siteSettingsForm.reset();
        siteTitleInput.disabled = true;
        saveSiteTitleBtn.disabled = true;
        siteSettingsModal.style.display = 'flex';
        document.getElementById('closeSiteSettingsBtn').focus();
        showStatus('siteSettingsStatus', '正在读取当前标题...', '');
        try {
            const settings = await window.siteSettings.load();
            if (version !== titleLoadVersion) return;
            siteTitleInput.value = settings.title;
            siteTitleInput.disabled = false;
            saveSiteTitleBtn.disabled = false;
            showStatus('siteSettingsStatus', '', '');
            siteTitleInput.focus();
        } catch (error) {
            if (version === titleLoadVersion) {
                showStatus('siteSettingsStatus', '读取网站标题失败，请关闭后重试', 'error');
            }
        }
    });

    document.getElementById('closeSiteSettingsBtn').addEventListener('click', closeSiteSettings);
    document.getElementById('cancelSiteSettingsBtn').addEventListener('click', closeSiteSettings);
    siteSettingsModal.addEventListener('click', event => {
        if (event.target === siteSettingsModal) closeSiteSettings();
    });
    siteSettingsModal.addEventListener('keydown', event => {
        if (event.key === 'Escape') closeSiteSettings();
        if (event.key === 'Tab') {
            const controls = siteSettingsModal.querySelectorAll('button:not(:disabled), input:not(:disabled)');
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }
    });

    siteSettingsForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (saveSiteTitleBtn.disabled) return;
        const title = siteTitleInput.value.trim();
        if (!title || title.length > 100 || /[\u0000-\u001f\u007f]/.test(title)) {
            showStatus('siteSettingsStatus', '网站标题须为1至100个字符，且不能包含换行或控制字符', 'error');
            siteTitleInput.focus();
            return;
        }
        saveSiteTitleBtn.disabled = true;
        siteTitleInput.disabled = true;
        showStatus('siteSettingsStatus', '正在保存网站标题...', '');
        try {
            const response = await adminFetch('/api/site-settings', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title })
            });
            const data = await response.json();
            if (response.ok && data.success) {
                window.siteSettings.apply(data);
                siteTitleInput.value = data.title;
            }
            showStatus('siteSettingsStatus', data.message || '保存失败，请重试', data.success ? 'success' : 'error');
        } catch (error) {
            showStatus('siteSettingsStatus', '保存网站标题失败，请重试', 'error');
        } finally {
            saveSiteTitleBtn.disabled = false;
            siteTitleInput.disabled = false;
        }
    });

    document.getElementById('manageAdminsBtn').addEventListener('click', () => {
        showStatus('manageAdminsStatus', '', '');
        manageAdminsModal.style.display = 'flex';
        loadAdmins();
    });

    document.getElementById('refreshAdminsBtn').addEventListener('click', () => {
        showStatus('manageAdminsStatus', '', '');
        loadAdmins();
    });

    window.closeManageAdminsModal = () => {
        manageAdminsModal.style.display = 'none';
        showStatus('manageAdminsStatus', '', '');
    };

    document.getElementById('addAdminBtn').addEventListener('click', () => {
        addAdminForm.reset();
        document.getElementById('addAdminStatus').textContent = '';
        addAdminModal.style.display = 'flex';
        document.getElementById('newAdminUsername').focus();
    });

    window.closeAddAdminModal = () => {
        addAdminModal.style.display = 'none';
        addAdminForm.reset();
        document.getElementById('addAdminStatus').textContent = '';
    };

    addAdminForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('newAdminUsername').value.trim();
        const password = document.getElementById('newAdminPassword').value;
        const confirmPassword = document.getElementById('confirmAdminPassword').value;
        if (!username) {
            showStatus('addAdminStatus', '用户名不能为空', 'error');
            return;
        }
        if (password !== confirmPassword) {
            showStatus('addAdminStatus', '两次输入的密码不一致', 'error');
            return;
        }

        const submitButton = addAdminForm.querySelector('button[type="submit"]');
        submitButton.disabled = true;
        showStatus('addAdminStatus', '正在添加管理员...', '');
        try {
            const response = await adminFetch('/api/admins', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            const data = await response.json();
            showStatus('addAdminStatus', data.message, data.success ? 'success' : 'error');
            if (data.success) addAdminForm.reset();
        } catch (error) {
            showStatus('addAdminStatus', '添加管理员失败，请重试', 'error');
        } finally {
            submitButton.disabled = false;
        }
    });

    document.getElementById('logoutBtn').addEventListener('click', async () => {
        try {
            const response = await adminFetch('/api/logout', { method: 'POST' });
            const data = await response.json();
            if (data.success) {
                loginForm.reset();
                showLoggedOut();
            } else {
                alert(data.message || '退出失败，请重试');
            }
        } catch (error) {
            alert('退出失败，请重试');
        }
    });
    
    // 监听文件选择，显示文件信息
    fileInput.addEventListener('change', (e) => {
        const files = e.target.files;
        if (files.length > 0) {
            document.getElementById('fileCount').textContent = files.length;
            document.getElementById('fileInfo').style.display = 'block';
            
            // 检测HTML文件
            const htmlFiles = Array.from(files).filter(file => 
                file.name.toLowerCase().endsWith('.html') || 
                file.name.toLowerCase().endsWith('.htm')
            );
            
            if (htmlFiles.length > 0) {
                const htmlFilesList = document.getElementById('htmlFilesList');
                htmlFilesList.innerHTML = htmlFiles.map((file, index) => {
                    const path = file.webkitRelativePath || file.name;
                    // 使用data属性而不是onclick，避免路径中的特殊字符问题
                    return `<button type="button" class="html-file-btn" data-path="${path.replace(/"/g, '&quot;')}">${path}</button>`;
                }).join('');
                // 为所有HTML文件按钮添加点击事件
                htmlFilesList.querySelectorAll('.html-file-btn').forEach(btn => {
                    btn.addEventListener('click', function() {
                        selectHtmlFile(this.getAttribute('data-path'));
                    });
                });
                document.getElementById('htmlFilesHint').style.display = 'block';
            } else {
                document.getElementById('htmlFilesHint').style.display = 'none';
            }
        } else {
            document.getElementById('fileInfo').style.display = 'none';
            document.getElementById('htmlFilesHint').style.display = 'none';
        }
    });
    
    // 上传文件
    uploadBtn.addEventListener('click', async () => {
        const files = fileInput.files;
        if (files.length === 0) {
            showStatus('uploadStatus', '请先选择文件夹', 'error');
            return;
        }

        uploadedFiles = Array.from(files);
        const formData = new FormData();
        
        // 先添加路径映射信息
        const pathMap = {};
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            formData.append('files', file);
            // 如果文件有相对路径（文件夹上传），保存路径映射
            if (file.webkitRelativePath) {
                pathMap[i] = file.webkitRelativePath;
            }
        }
        
        // 将路径映射作为JSON字符串发送（作为文本字段）
        if (Object.keys(pathMap).length > 0) {
            const pathMapJson = JSON.stringify(pathMap);
            formData.append('pathMap', pathMapJson);
            console.log('路径映射:', pathMap);
            console.log('路径映射JSON长度:', pathMapJson.length);
        } else {
            console.log('未检测到相对路径信息');
        }
        
        console.log(`准备上传 ${files.length} 个文件`);
        console.log('FormData键:', Array.from(formData.keys()));
        
        showStatus('uploadStatus', `正在上传 ${files.length} 个文件，请稍候...`, '');
        uploadBtn.disabled = true;
        uploadBtn.textContent = '上传中...';
        
        // 创建超时控制器
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 300000); // 5分钟超时
        
        try {
            console.log('开始发送请求...');
            const startTime = Date.now();
            
            const response = await adminFetch('/api/upload-subsite', {
                method: 'POST',
                body: formData,
                signal: controller.signal
            });
            
            clearTimeout(timeoutId);
            const elapsed = Date.now() - startTime;
            console.log(`收到响应，耗时: ${elapsed}ms`);
            console.log('响应状态:', response.status, response.statusText);
            
            if (!response.ok) {
                const errorText = await response.text();
                console.error('响应错误内容:', errorText);
                throw new Error(`HTTP错误: ${response.status} - ${errorText}`);
            }
            
            const data = await response.json();
            console.log('响应数据:', data);
            
            if (data.success) {
                currentUploadId = data.uploadId;
                document.getElementById('uploadId').value = data.uploadId;
                document.getElementById('infoSection').style.display = 'block';
                const successMsg = data.successCount 
                    ? `上传成功！共上传 ${data.successCount} 个文件${data.errorCount > 0 ? `，${data.errorCount} 个文件失败` : ''}`
                    : data.message;
                showStatus('uploadStatus', successMsg, 'success');
                // 滚动到设置区域
                document.getElementById('infoSection').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            } else {
                showStatus('uploadStatus', data.message || '上传失败', 'error');
            }
        } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === 'AbortError') {
                showStatus('uploadStatus', '上传超时，请检查网络连接或文件大小', 'error');
            } else {
                console.error('上传错误:', error);
                showStatus('uploadStatus', `上传失败: ${error.message}`, 'error');
            }
        } finally {
            uploadBtn.disabled = false;
            uploadBtn.textContent = '上传文件夹';
        }
    });
    
    // 保存子网站信息
    subsiteForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const name = document.getElementById('subsiteName').value;
        const defaultPage = document.getElementById('defaultPage').value;
        const grade = document.getElementById('grade').value;
        const uploadId = document.getElementById('uploadId').value;
        
        if (!uploadId) {
            showStatus('saveStatus', '请先上传文件', 'error');
            return;
        }
        
        try {
            const response = await adminFetch('/api/save-subsite', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ uploadId, name, defaultPage, grade })
            });
            
            const data = await response.json();
            
            if (data.success) {
                showStatus('saveStatus', data.message, 'success');
                subsiteForm.reset();
                document.getElementById('infoSection').style.display = 'none';
                document.getElementById('fileInfo').style.display = 'none';
                document.getElementById('htmlFilesHint').style.display = 'none';
                fileInput.value = '';
                currentUploadId = null;
                uploadedFiles = [];
                loadSubsites();
                // 滚动到列表区域
                setTimeout(() => {
                    document.querySelector('.subsites-list-section').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }, 500);
            } else {
                showStatus('saveStatus', data.message, 'error');
            }
        } catch (error) {
            showStatus('saveStatus', '保存失败，请重试', 'error');
        }
    });
    
    // 修改密码
    changePasswordBtn.addEventListener('click', () => {
        passwordModal.style.display = 'flex';
    });
    
    // 关闭密码模态框
    const closePasswordModal = () => {
        passwordModal.style.display = 'none';
        changePasswordForm.reset();
        document.getElementById('passwordStatus').textContent = '';
    };
    
    window.closePasswordModal = closePasswordModal;
    
    // 关闭编辑模态框
    const closeEditModal = () => {
        editSubsiteModal.style.display = 'none';
        editSubsiteForm.reset();
        document.getElementById('editStatus').textContent = '';
    };
    
    window.closeEditModal = closeEditModal;
    
    // 为所有关闭按钮添加事件（如果有多个）
    closeModal.forEach(closeBtn => {
        if (closeBtn.closest('#passwordModal')) {
            closeBtn.addEventListener('click', closePasswordModal);
        } else if (closeBtn.closest('#editSubsiteModal')) {
            closeBtn.addEventListener('click', closeEditModal);
        }
    });
    
    changePasswordForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const oldPassword = document.getElementById('oldPassword').value;
        const newPassword = document.getElementById('newPassword').value;
        const confirmPassword = document.getElementById('confirmPassword').value;
        
        if (newPassword !== confirmPassword) {
            showStatus('passwordStatus', '两次输入的密码不一致', 'error');
            return;
        }
        
        try {
            const response = await adminFetch('/api/change-password', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ oldPassword, newPassword })
            });
            
            const data = await response.json();
            
            if (data.success) {
                showStatus('passwordStatus', data.message, 'success');
                setTimeout(() => {
                    passwordModal.style.display = 'none';
                    changePasswordForm.reset();
                }, 1500);
            } else {
                showStatus('passwordStatus', data.message, 'error');
            }
        } catch (error) {
            showStatus('passwordStatus', '修改失败，请重试', 'error');
        }
    });

    if (await checkLogin()) {
        loadSubsites();
    }
});

async function loadSubsites() {
    const subsitesList = document.getElementById('adminSubsitesList');
    
    try {
        const response = await fetch('/api/subsites');
        const subsites = await response.json();
        
        // 筛选年级
        const filteredSubsites = subsites.filter(s => s.grade === adminCurrentFilter);
        
        if (filteredSubsites.length === 0) {
            subsitesList.innerHTML = '<p class="loading">暂无子网站</p>';
            return;
        }
        
        subsitesList.innerHTML = `
            <div class="subsite-row">
                <div>显示和名称</div>
                <div>年级</div>
                <div>默认页面</div>
                <div>创建时间</div>
                <div>操作</div>
            </div>
            ${filteredSubsites.map((subsite, index) => `
                <div class="subsite-row" data-id="${subsite.id}">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <input type="checkbox" ${subsite.visible !== false ? 'checked' : ''} 
                               onchange="toggleSubsiteVisible('${subsite.id}', this.checked)" 
                               style="width: auto; cursor: pointer;" 
                               title="在主页中显示">
                        <span>${subsite.name}</span>
                    </div>
                    <div>${subsite.grade}</div>
                    <div>${subsite.defaultPage}</div>
                    <div>${new Date(subsite.createTime).toLocaleString('zh-CN')}</div>
                    <div class="row-actions">
                        <button class="btn btn-secondary" onclick="moveSubsite('${subsite.id}', 'up')" ${index === 0 ? 'disabled' : ''} title="上移">↑</button>
                        <button class="btn btn-secondary" onclick="moveSubsite('${subsite.id}', 'down')" ${index === filteredSubsites.length - 1 ? 'disabled' : ''} title="下移">↓</button>
                        <button class="btn btn-primary" onclick="editSubsite('${subsite.id}')" style="background: #28a745; padding: 5px 10px; font-size: 12px;">编辑</button>
                        <button class="btn btn-danger" onclick="deleteSubsite('${subsite.id}')">删除</button>
                    </div>
                </div>
            `).join('')}
        `;
    } catch (error) {
        subsitesList.innerHTML = '<p class="loading" style="color: red;">加载失败，请刷新页面</p>';
    }
}

async function deleteSubsite(id) {
    if (!confirm('确定要删除这个子网站吗？此操作不可恢复！')) {
        return;
    }
    
    try {
        const response = await adminFetch(`/api/subsites/${id}`, {
            method: 'DELETE'
        });
        
        const data = await response.json();
        
        if (data.success) {
            alert(data.message);
            loadSubsites();
        } else {
            alert(data.message);
        }
    } catch (error) {
        alert('删除失败，请重试');
    }
}

function showStatus(elementId, message, type) {
    const element = document.getElementById(elementId);
    element.textContent = message;
    element.className = `status-message ${type}`;
}

// 编辑子网站
async function editSubsite(id) {
    try {
        // 先获取子网站信息
        const response = await fetch('/api/subsites');
        const subsites = await response.json();
        const subsite = subsites.find(s => s.id === id);
        
        if (!subsite) {
            alert('子网站不存在');
            return;
        }
        
        const editModal = document.getElementById('editSubsiteModal');
        const editForm = document.getElementById('editSubsiteForm');
        
        // 填充表单
        document.getElementById('editSubsiteId').value = id;
        document.getElementById('editSubsiteName').value = subsite.name;
        document.getElementById('editDefaultPage').value = subsite.defaultPage;
        document.getElementById('editGrade').value = subsite.grade;
        // visible默认为true（如果不存在）
        document.getElementById('editVisible').checked = subsite.visible !== false;
        
        // 显示模态框
        editModal.style.display = 'flex';
        
        // 确保表单事件监听器只添加一次
        if (!editForm.hasAttribute('data-listener-added')) {
            editForm.setAttribute('data-listener-added', 'true');
            editForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                
                const editId = document.getElementById('editSubsiteId').value;
                const editName = document.getElementById('editSubsiteName').value;
                const editDefaultPage = document.getElementById('editDefaultPage').value;
                const editGrade = document.getElementById('editGrade').value;
                const editVisible = document.getElementById('editVisible').checked;
                
                try {
                    const response = await adminFetch(`/api/subsites/${editId}`, {
                        method: 'PUT',
                        headers: {
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            name: editName,
                            defaultPage: editDefaultPage,
                            grade: editGrade,
                            visible: editVisible
                        })
                    });
                    
                    const data = await response.json();
                    
                    if (data.success) {
                        showStatus('editStatus', data.message, 'success');
                        setTimeout(() => {
                            closeEditModal();
                            loadSubsites();
                        }, 1000);
                    } else {
                        showStatus('editStatus', data.message || '修改失败', 'error');
                    }
                } catch (error) {
                    showStatus('editStatus', '修改失败，请重试', 'error');
                }
            });
        }
    } catch (error) {
        alert('获取子网站信息失败，请重试');
    }
}

window.editSubsite = editSubsite;

// 切换子网站可见性
async function toggleSubsiteVisible(id, visible) {
    try {
        // 先获取子网站信息
        const response = await fetch('/api/subsites');
        const subsites = await response.json();
        const subsite = subsites.find(s => s.id === id);
        
        if (!subsite) {
            alert('子网站不存在');
            return;
        }
        
        // 调用更新API
        const updateResponse = await adminFetch(`/api/subsites/${id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                name: subsite.name,
                defaultPage: subsite.defaultPage,
                grade: subsite.grade,
                visible: visible
            })
        });
        
        const data = await updateResponse.json();
        
        if (data.success) {
            // 更新成功后重新加载列表
            await loadSubsites();
        } else {
            alert(data.message || '更新失败');
            // 如果失败，重新加载列表以恢复复选框状态
            await loadSubsites();
        }
    } catch (error) {
        console.error('切换可见性错误:', error);
        alert('操作失败，请重试: ' + error.message);
        // 发生错误时重新加载列表以恢复状态
        await loadSubsites();
    }
}

window.toggleSubsiteVisible = toggleSubsiteVisible;

// 调换子网站位置
let isMoving = false; // 防止重复点击
async function moveSubsite(id, direction) {
    // 如果正在移动，忽略新的请求
    if (isMoving) {
        return;
    }
    
    try {
        isMoving = true; // 设置移动状态
        
        console.log('移动子网站:', id, direction);
        const response = await adminFetch(`/api/subsites/${id}/move`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ direction })
        });
        
        if (!response.ok) {
            const errorText = await response.text();
            console.error('HTTP错误:', response.status, errorText);
            alert(`移动失败: HTTP ${response.status}`);
            isMoving = false; // 重置状态
            return;
        }
        
        const data = await response.json();
        console.log('移动响应:', data);
        
        if (data.success) {
            // 等待加载完成后再重置状态
            await loadSubsites();
        } else {
            alert(data.message || '移动失败');
        }
    } catch (error) {
        console.error('移动错误:', error);
        alert('移动失败，请重试: ' + error.message);
    } finally {
        isMoving = false; // 确保状态被重置
    }
}

// 选择HTML文件作为首页
function selectHtmlFile(filePath) {
    document.getElementById('defaultPage').value = filePath;
    // 高亮显示选中的按钮
    document.querySelectorAll('.html-file-btn').forEach(btn => {
        btn.classList.remove('selected');
        if (btn.getAttribute('data-path') === filePath || btn.textContent === filePath) {
            btn.classList.add('selected');
        }
    });
}

