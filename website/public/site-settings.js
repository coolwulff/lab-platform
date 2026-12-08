// 首页、登录页和后台共用同一份网站标题。
(() => {
    function apply(settings) {
        if (typeof settings.title !== 'string' || !settings.title.trim()) {
            throw new Error('网站标题配置无效');
        }
        const pageTitle = document.body.dataset.pageTitle;
        document.title = pageTitle ? `${settings.title} - ${pageTitle}` : settings.title;
        document.querySelectorAll('[data-site-title]').forEach(element => {
            element.textContent = settings.title;
        });
    }

    async function load() {
        const response = await fetch('/api/site-settings', { cache: 'no-store' });
        const settings = await response.json();
        if (!response.ok || !settings.success) {
            throw new Error(settings.message || '读取网站标题失败');
        }
        apply(settings);
        return settings;
    }

    window.siteSettings = { load, apply };
    const refresh = () => load().catch(error => console.warn('网站标题加载失败:', error));
    // 首次标题已由服务器写入 HTML，无需等待异步请求。
    // 切回已打开的页面时也同步管理员修改后的标题。
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refresh();
    });
    window.addEventListener('pageshow', event => {
        if (event.persisted) refresh();
    });
})();
