// 主页逻辑
let currentFilter = '预备年级'; // 默认显示预备年级

document.addEventListener('DOMContentLoaded', () => {
    loadSubsites();
    
    // 为所有筛选按钮添加点击事件
    const filterButtons = document.querySelectorAll('.filter-btn');
    filterButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            // 移除所有按钮的active类
            filterButtons.forEach(b => b.classList.remove('active'));
            // 为当前按钮添加active类
            btn.classList.add('active');
            // 更新当前筛选值
            currentFilter = btn.getAttribute('data-grade');
            // 重新加载子网站
            loadSubsites();
        });
    });
});

async function loadSubsites() {
    const subsitesList = document.getElementById('subsitesList');
    
    try {
        const response = await fetch('/api/subsites');
        const subsites = await response.json();
        
        // 筛选年级和可见性
        const filteredSubsites = subsites.filter(s => 
            s.grade === currentFilter && (s.visible !== false)
        );
        
        if (filteredSubsites.length === 0) {
            subsitesList.innerHTML = '<p class="loading">暂无子网站</p>';
            return;
        }
        
        subsitesList.innerHTML = filteredSubsites.map(subsite => `
            <div class="subsite-card" onclick="openSubsite('${subsite.id}', '${subsite.defaultPage}')">
                <h3>${subsite.name}</h3>
                <span class="grade">${subsite.grade}</span>
                <p class="time">创建时间: ${new Date(subsite.createTime).toLocaleDateString('zh-CN')}</p>
            </div>
        `).join('');
    } catch (error) {
        subsitesList.innerHTML = '<p class="loading" style="color: red;">加载失败，请刷新页面</p>';
    }
}

function openSubsite(id, defaultPage) {
    window.open(`/subsites/${id}/${defaultPage}`, '_blank');
}

