const fs = require('fs');
const path = require('path');

const DEFAULT_TITLE = '建平西校信息课学习实验平台';
const SETTINGS_FILE = path.join(__dirname, 'data', 'site-settings.json');

function readSettings() {
  if (!fs.existsSync(SETTINGS_FILE)) return { title: DEFAULT_TITLE };
  const settings = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
  if (typeof settings.title !== 'string' || !settings.title.trim()) {
    throw new Error('网站标题配置无效');
  }
  return { title: settings.title };
}

function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, character => entities[character]);
}

module.exports = function setupSiteSettings(app, requireAdmin) {
  // 页面在首次响应中就带上当前标题，避免先显示默认标题再由脚本替换。
  // 这些路由必须注册在 express.static 之前。
  function renderPage(filename) {
    return (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const { title } = readSettings();
        const template = fs.readFileSync(path.join(__dirname, 'public', filename), 'utf8');
        const html = template.replaceAll('{{SITE_TITLE}}', () => escapeHtml(title));
        res.type('html').send(html);
      } catch (error) {
        console.error('加载网站页面失败:', error);
        res.status(500).type('text').send('加载页面失败，请稍后刷新重试');
      }
    };
  }

  app.get(['/', '/index.html'], renderPage('index.html'));
  app.get('/login.html', renderPage('login.html'));
  app.get('/admin.html', renderPage('admin.html'));

  app.get('/api/site-settings', (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const settings = readSettings();
      res.json({ success: true, title: settings.title });
    } catch (error) {
      console.error('读取网站标题失败:', error);
      res.status(500).json({ success: false, message: '读取网站标题失败，请重试' });
    }
  });

  app.put('/api/site-settings', requireAdmin, (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!title || title.length > 100 || /[\u0000-\u001f\u007f]/.test(title)) {
      return res.status(400).json({ success: false, message: '网站标题须为1至100个字符，且不能包含换行或控制字符' });
    }

    const temporaryFile = `${SETTINGS_FILE}.tmp`;
    try {
      fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
      // 先写临时文件再替换，写入失败时保留上次保存的标题。
      fs.writeFileSync(temporaryFile, JSON.stringify({ title }, null, 2), 'utf8');
      fs.renameSync(temporaryFile, SETTINGS_FILE);
      res.json({ success: true, message: '网站标题已保存，全站刷新后生效', title });
    } catch (error) {
      console.error('保存网站标题失败:', error);
      res.status(500).json({ success: false, message: '保存网站标题失败，请重试' });
    } finally {
      try {
        fs.rmSync(temporaryFile, { force: true });
      } catch (error) {
        console.error('清理网站标题临时文件失败:', error);
      }
    }
  });
};
