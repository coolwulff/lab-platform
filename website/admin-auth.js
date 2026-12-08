const crypto = require('crypto');
const bcrypt = require('bcrypt');
const createAdminStore = require('./admin-store');

const SESSION_COOKIE = 'admin_session';
const SESSION_DURATION = 8 * 60 * 60 * 1000;

function validUsername(username) {
  return typeof username === 'string' && username.trim().length > 0 && username.trim().length <= 64;
}

function validPassword(password) {
  return typeof password === 'string' && password.length >= 6 && Buffer.byteLength(password, 'utf8') <= 72;
}

module.exports = function setupAdminAuth(app) {
  const admins = createAdminStore();
  const sessions = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [token, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(token);
    }
  }, 15 * 60 * 1000);
  cleanup.unref();

  function cookieOptions(req) {
    return { httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/' };
  }

  function getToken(req) {
    const cookie = (req.headers.cookie || '').split(';')
      .map(part => part.trim()).find(part => part.startsWith(`${SESSION_COOKIE}=`));
    const token = cookie ? cookie.slice(SESSION_COOKIE.length + 1) : '';
    return /^[a-f0-9]{64}$/.test(token) ? token : null;
  }

  function createSession(req, res, username) {
    sessions.delete(getToken(req));
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { username, expiresAt: Date.now() + SESSION_DURATION });
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions(req), maxAge: SESSION_DURATION });
  }

  function requireAdmin(req, res, next) {
    res.set('Cache-Control', 'no-store');
    const token = getToken(req);
    const session = sessions.get(token);
    if (!session || session.expiresAt <= Date.now() || !admins.find(session.username)) {
      sessions.delete(token);
      res.clearCookie(SESSION_COOKIE, cookieOptions(req));
      return res.status(401).json({ success: false, message: '请先登录管理员账号' });
    }
    req.admin = { username: session.username };
    req.adminSessionToken = token;
    next();
  }

  app.post('/api/login', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { username, password } = req.body || {};
    if (!validUsername(username) || typeof password !== 'string' || !password || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ success: false, message: '请填写有效的用户名和密码' });
    }

    try {
      const admin = admins.find(username.trim());
      if (!admin || !await bcrypt.compare(password, admin.password)) {
        return res.status(401).json({ success: false, message: '用户名或密码错误' });
      }
      // 密码校验期间如果账号密码已发生变化，则要求重新登录。
      if (admins.find(admin.username)?.password !== admin.password) {
        return res.status(401).json({ success: false, message: '账号密码已变更，请重新登录' });
      }
      createSession(req, res, admin.username);
      res.json({ success: true, message: '登录成功', username: admin.username });
    } catch (error) {
      console.error('管理员登录失败:', error);
      res.status(500).json({ success: false, message: '登录失败，请重试' });
    }
  });

  app.get('/api/session', requireAdmin, (req, res) => {
    res.json({ success: true, username: req.admin.username });
  });

  app.post('/api/logout', (req, res) => {
    res.set('Cache-Control', 'no-store');
    sessions.delete(getToken(req));
    res.clearCookie(SESSION_COOKIE, cookieOptions(req));
    res.json({ success: true, message: '已退出登录' });
  });

  app.get('/api/admins', requireAdmin, (req, res) => {
    try {
      res.json({ success: true, admins: admins.list(), username: req.admin.username });
    } catch (error) {
      console.error('获取管理员列表失败:', error);
      res.status(500).json({ success: false, message: '获取管理员列表失败，请重试' });
    }
  });

  app.delete('/api/admins', requireAdmin, (req, res) => {
    const { username } = req.body || {};
    if (!validUsername(username)) {
      return res.status(400).json({ success: false, message: '请提供有效的管理员用户名' });
    }

    try {
      const targetUsername = username.trim();
      const result = admins.remove(targetUsername, req.admin.username);
      if (result === 'not-found') {
        return res.status(404).json({ success: false, message: '该管理员不存在，请刷新列表' });
      }
      if (result === 'current-admin') {
        return res.status(400).json({ success: false, message: '不能删除当前登录的管理员账号' });
      }
      if (result === 'last-admin') {
        return res.status(400).json({ success: false, message: '至少需要保留一个管理员账号' });
      }
      for (const [token, session] of sessions) {
        if (session.username === targetUsername) sessions.delete(token);
      }
      res.json({ success: true, message: '管理员删除成功，该账号的登录会话已失效' });
    } catch (error) {
      console.error('删除管理员失败:', error);
      res.status(500).json({ success: false, message: '删除管理员失败，请重试' });
    }
  });

  app.post('/api/admins', requireAdmin, async (req, res) => {
    const { username, password } = req.body || {};
    if (!validUsername(username)) {
      return res.status(400).json({ success: false, message: '用户名不能为空，且不能超过64个字符' });
    }
    if (!validPassword(password)) {
      return res.status(400).json({ success: false, message: '密码至少6个字符，且不能超过72个UTF-8字节' });
    }

    try {
      const passwordHash = await bcrypt.hash(password, 10);
      // 处理哈希期间可能发生的退出登录或会话过期。
      if (!sessions.has(req.adminSessionToken) || sessions.get(req.adminSessionToken).expiresAt <= Date.now() || !admins.find(req.admin.username)) {
        return res.status(401).json({ success: false, message: '登录已失效，请重新登录' });
      }
      if (!admins.add(username.trim(), passwordHash)) {
        return res.status(409).json({ success: false, message: '该用户名已存在' });
      }
      res.status(201).json({ success: true, message: '管理员添加成功' });
    } catch (error) {
      console.error('添加管理员失败:', error);
      res.status(500).json({ success: false, message: '添加管理员失败，请重试' });
    }
  });

  app.post('/api/change-password', requireAdmin, async (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    if (typeof oldPassword !== 'string' || !oldPassword || Buffer.byteLength(oldPassword, 'utf8') > 72) {
      return res.status(400).json({ success: false, message: '请填写有效的原密码' });
    }
    if (!validPassword(newPassword)) {
      return res.status(400).json({ success: false, message: '新密码至少6个字符，且不能超过72个UTF-8字节' });
    }

    try {
      const admin = admins.find(req.admin.username);
      if (!admin || !await bcrypt.compare(oldPassword, admin.password)) {
        return res.status(400).json({ success: false, message: '原密码错误' });
      }
      const passwordHash = await bcrypt.hash(newPassword, 10);
      if (!sessions.has(req.adminSessionToken) || sessions.get(req.adminSessionToken).expiresAt <= Date.now()) {
        return res.status(401).json({ success: false, message: '登录已失效，请重新登录' });
      }
      if (!admins.changePassword(admin.username, admin.password, passwordHash)) {
        return res.status(409).json({ success: false, message: '密码已发生变化，请重新登录后再修改' });
      }
      // 仅修改当前账号的密码，并注销该账号的其他登录会话。
      for (const [token, session] of sessions) {
        if (session.username === admin.username) sessions.delete(token);
      }
      createSession(req, res, admin.username);
      res.json({ success: true, message: '密码修改成功' });
    } catch (error) {
      console.error('修改管理员密码失败:', error);
      res.status(500).json({ success: false, message: '密码修改失败，请重试' });
    }
  });

  return requireAdmin;
};
